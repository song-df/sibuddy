"""Account login and session handling shared by both cloud editions."""
from .cloud_name import NAME

import hashlib
import json
import os
import re
import secrets
import time
from collections import deque

from fastapi import HTTPException, Request
from fastapi.responses import Response

from .passwords import check_password, password_hash

COOKIE = f'{NAME}_cloud_console'
LOGIN_MEMORY_TTL = 7 * 86400
SESSION_TTL = 8 * 3600


def login_lifetime(data):
    remember = data.get('remember_login', False)
    if type(remember) is not bool:
        raise HTTPException(422, {'code': 'invalid_request', 'message': '登录记忆选项无效。'})
    return LOGIN_MEMORY_TTL if remember else SESSION_TTL


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


class AccountContext:
    def __init__(self, clock=time.time):
        self.clock = clock
        self.attempts = {}

    def fail(self, status=401, code='identity_unauthorized', message='设备身份无效或已过期，请从已登录的可信设备重新扫码授权。'):
        raise HTTPException(status, detail={'code': code, 'message': message})

    def rate(self, request):
        now = self.clock()
        address = request.headers.get(f'x-{NAME}-client-ip') if request.client and request.client.host in ('127.0.0.1', '::1') else None
        address = address or (request.client.host if request.client else 'unknown')
        for key, values in list(self.attempts.items()):
            while values and values[0] <= now - 60: values.popleft()
            if not values: self.attempts.pop(key, None)
        if len(self.attempts) >= 4096 and address not in self.attempts: self.fail(429, 'identity_rate_limited', '请求过于频繁，请稍后重试。')
        values = self.attempts.setdefault(address, deque())
        if len(values) >= 12: self.fail(429, 'identity_rate_limited', '请求过于频繁，请稍后重试。')
        values.append(now)


def account_schema(store):
    with store.connect() as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS identity_accounts(id TEXT PRIMARY KEY,name TEXT NOT NULL,created REAL NOT NULL);
            CREATE TABLE IF NOT EXISTS console_passwords(account TEXT PRIMARY KEY,
                username TEXT NOT NULL UNIQUE COLLATE BINARY,verifier TEXT NOT NULL,epoch INTEGER NOT NULL,enabled INTEGER NOT NULL DEFAULT 1);
            CREATE TABLE IF NOT EXISTS console_sessions(token_hash TEXT PRIMARY KEY,role TEXT NOT NULL,
                subject TEXT NOT NULL,csrf TEXT NOT NULL,expires REAL NOT NULL,epoch INTEGER NOT NULL);
        """)


def register_accounts(app, store, identity):
    account_schema(store)
    prefix = '/api/v1/console'
    dummy = password_hash(secrets.token_urlsafe(32))

    async def body(request, allowed, *, limit=8192):
        data = bytearray()
        async for chunk in request.stream():
            data.extend(chunk)
            if len(data) > limit: identity.fail(413, 'request_too_large', '请求过大。')
        try: value = json.loads(data or b'{}')
        except (ValueError, UnicodeError): identity.fail(422, 'invalid_request', '请求格式无效。')
        if not isinstance(value, dict) or set(value)-set(allowed): identity.fail(422, 'invalid_request', '请求字段无效。')
        return value

    registration_enabled = os.environ.get(f'{NAME.upper()}_REGISTRATION_ENABLED') == '1'

    def start(request, response, role, subject, epoch=0, *, remember=False):
        lifetime = login_lifetime({'remember_login': remember})
        token, csrf = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        with store.connect() as db:
            db.execute('DELETE FROM console_sessions WHERE expires<=? OR token_hash=?', (identity.clock(), digest(request.cookies.get(COOKIE, ''))))
            count = db.execute('SELECT COUNT(*) FROM console_sessions').fetchone()[0]
            if count >= 4096: identity.fail(429, 'console_busy', '登录会话已达上限，请稍后重试。')
            db.execute('INSERT INTO console_sessions VALUES(?,?,?,?,?,?)', (hashlib.sha256(token.encode()).hexdigest(), role, subject, csrf, identity.clock()+lifetime, epoch))
        response.set_cookie(COOKIE, token, httponly=True, secure=True, samesite='strict', max_age=lifetime if remember else None, path='/')
        return {'role': role, 'username': subject, 'csrf_token': csrf}

    def session(request, role=None):
        with store.connect() as db:
            value = db.execute('SELECT * FROM console_sessions WHERE token_hash=? AND expires>?', (hashlib.sha256(request.cookies.get(COOKIE, '').encode()).hexdigest(), identity.clock())).fetchone()
            if not value: identity.fail(401, 'console_login_required', '请登录云端账号。')
            if role and value['role'] != role: identity.fail(403, 'role_denied', '当前账号没有此权限。')
            if value['role'] == 'user':
                password = db.execute('SELECT epoch FROM console_passwords WHERE account=? AND enabled=1', (value['subject'],)).fetchone()
                if not password or password['epoch'] != value['epoch']: identity.fail(401, 'console_login_required', '密码状态已更新，请重新登录。')
        if request.method != 'GET' and not secrets.compare_digest(request.headers.get('x-csrf-token', ''), value['csrf']): identity.fail(403, 'csrf_invalid', '请求校验失败，请刷新页面。')
        return dict(value)

    if registration_enabled:
        from .registration import register as register_email_signup
        register_email_signup(app, store, identity, body, session)

    def password_account(data):
        username, proof = data.get('username'), data.get('proof')
        if not isinstance(username, str) or not isinstance(proof, str) or not 3 <= len(username) <= 64 or not re.fullmatch(r'cloud-login-v1\.[A-Za-z0-9_-]{43}', proof):
            identity.fail(401, 'invalid_credentials', '账号或密码不正确。')
        with store.connect() as db:
            row = db.execute('SELECT * FROM console_passwords WHERE username=? AND enabled=1', (username,)).fetchone()
        correct = check_password(proof, row['verifier'] if row else dummy)
        if not row or not correct: identity.fail(401, 'invalid_credentials', '账号或密码不正确。')
        return dict(row)

    @app.post(prefix+'/login')
    async def login(request: Request, response: Response):
        data = await body(request, ('username', 'proof', 'remember_login')); identity.rate(request)
        user = password_account(data)
        return start(request, response, 'user', user['account'], user['epoch'], remember=data.get('remember_login', False))

    @app.get(prefix+'/session')
    async def me(request: Request):
        value = session(request)
        return {'role': value['role'], 'csrf_token': value['csrf']}

    @app.post(prefix+'/logout')
    async def logout(request: Request, response: Response):
        value = session(request)
        with store.connect() as db: db.execute('DELETE FROM console_sessions WHERE token_hash=?', (value['token_hash'],))
        response.delete_cookie(COOKIE, path='/'); return {'ok': True}

    return body, session, start, password_account, dummy
