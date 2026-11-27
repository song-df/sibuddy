"""Email-verified cloud accounts. Registration is opt-in per deployment."""
from .cloud_name import NAME

import asyncio
import configparser
import hashlib
import hmac
import logging
import os
import re
import secrets
import smtplib
import ssl
from email.message import EmailMessage

from fastapi import Request

from .passwords import password_hash

PREFIX = '/api/v1/console/registration'
CODE_TTL = 600
RESEND_DELAY = 60
MAX_ATTEMPTS = 5
MAILBOX = re.compile(r"[A-Za-z0-9_+%-]+(?:\.[A-Za-z0-9_+%-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,63}")


def send_code(email, code, *, binding=False):
    config = configparser.ConfigParser(interpolation=None)
    path = os.environ.get(f'{NAME.upper()}_REGISTRATION_MAIL_CONFIG', f'/etc/{NAME}-registration-mail.ini')
    with open(path, encoding='utf-8') as settings:
        config.read_file(settings)
    sender = config.get('mail', 'account')
    credential = config.get('smtp', 'auth_code', fallback='') or config.get('mail', 'auth_code')
    if not MAILBOX.fullmatch(sender) or not credential:
        raise ValueError('mail configuration')
    host = config.get('smtp', 'host', fallback='smtp.qq.com')
    port = config.getint('smtp', 'port', fallback=465)
    mode = config.get('smtp', 'tls', fallback='implicit')
    message = EmailMessage()
    message['From'] = sender
    message['To'] = email
    purpose = '绑定邮箱' if binding else '注册'
    message['Subject'] = f'AI拍档{purpose}验证码'
    message.set_content(f'你的{purpose}验证码是 {code}，10 分钟内有效。请在你发起操作的页面输入。')
    context = ssl.create_default_context()
    if mode == 'implicit':
        client = smtplib.SMTP_SSL(host, port, timeout=10, context=context)
    elif mode == 'starttls':
        client = smtplib.SMTP(host, port, timeout=10)
    else:
        raise ValueError('invalid TLS mode')
    try:
        if mode == 'starttls':
            client.starttls(context=context)
        client.login(sender, credential)
        client.send_message(message)
    finally:
        client.close()


def code_digest(challenge, code):
    # Only the requester has the random HMAC key. The DB stores its hash.
    return hmac.digest(challenge.encode(), code.encode(), 'sha256')


def register(app, store, identity, body, session):
    with store.connect() as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS registration_codes (
                challenge_hash BLOB PRIMARY KEY, email TEXT NOT NULL, code_hash BLOB NOT NULL,
                issued REAL NOT NULL, delivered INTEGER NOT NULL DEFAULT 0,
                attempts INTEGER NOT NULL DEFAULT 0);
            CREATE INDEX IF NOT EXISTS registration_codes_email ON registration_codes(email,issued);
            CREATE TABLE IF NOT EXISTS registration_emails (
                email TEXT PRIMARY KEY, account TEXT UNIQUE NOT NULL);
        """)
        db.execute('BEGIN IMMEDIATE')
        if not any(row['name'] == 'session_scope' for row in db.execute('PRAGMA table_info(registration_codes)')):
            db.execute('ALTER TABLE registration_codes ADD COLUMN session_scope TEXT')

    @app.post(PREFIX + '/send')
    async def send(request: Request):
        return await send_challenge(request)

    @app.post('/api/v1/console/account/email/send')
    async def send_binding(request: Request):
        return await send_challenge(request, session(request, 'user'))

    async def send_challenge(request, actor=None):
        identity.rate(request)
        data = await body(request, ('email',))
        email = data.get('email')
        if not isinstance(email, str) or len(email) > 254 or not MAILBOX.fullmatch(email):
            identity.fail(422, 'invalid_email', '请输入有效的邮箱地址。')
        email = email.lower()
        challenge = secrets.token_urlsafe(32)
        key = hashlib.sha256(challenge.encode()).digest()
        code = f'{secrets.randbelow(1000000):06d}'
        now = identity.clock()
        with store.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            if actor and db.execute('SELECT 1 FROM registration_emails WHERE account=?', (actor['subject'],)).fetchone():
                identity.fail(409, 'account_email_already_bound', '当前账号已绑定邮箱。')
            db.execute('DELETE FROM registration_codes WHERE issued<=?', (now-CODE_TTL,))
            if db.execute('SELECT 1 FROM registration_codes WHERE email=? AND issued>?', (email, now-RESEND_DELAY)).fetchone():
                identity.fail(429, 'resend_limited', '请在一分钟后重新发送。')
            db.execute('INSERT INTO registration_codes(challenge_hash,email,code_hash,issued,session_scope) VALUES(?,?,?,?,?)',
                       (key, email, code_digest(challenge, code), now, actor['token_hash'] if actor else None))
        try:
            await asyncio.to_thread(send_code, email, code, binding=actor is not None)
        except (ValueError, OSError, configparser.Error, OverflowError) as error:
            logging.getLogger(__name__).warning('Registration mail failed (%s)', type(error).__name__)
            identity.fail(503, 'mail_unavailable', '邮件暂时发送失败，请在一分钟后重试。')
        with store.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            # Only a successful newer delivery supersedes a usable challenge.
            if db.execute('UPDATE registration_codes SET delivered=1 WHERE challenge_hash=?', (key,)).rowcount != 1:
                identity.fail(409, 'challenge_superseded', '请使用最近一次成功发送的验证邮件。')
            db.execute('DELETE FROM registration_codes WHERE email=? AND issued<?', (email, now))
        return {'challenge': challenge, 'expires_in': CODE_TTL}

    @app.post(PREFIX + '/verify', status_code=201)
    async def verify(request: Request):
        identity.rate(request)
        data = await body(request, ('challenge', 'code', 'username', 'proof'))
        username, proof = data.get('username'), data.get('proof')
        if not isinstance(username, str) or not re.fullmatch(r'[\w.@+-]{3,64}', username):
            identity.fail(422, 'invalid_username', '用户名需为 3 至 64 个字母、数字、汉字或 . @ + - _。')
        if not isinstance(proof, str) or not re.fullmatch(r'cloud-login-v1\.[A-Za-z0-9_-]{43}', proof):
            identity.fail(422, 'invalid_proof', '请重新输入登录密码。')
        return accept_challenge(data, username=username, proof=proof)

    @app.post('/api/v1/console/account/email/verify')
    async def verify_binding(request: Request):
        actor = session(request, 'user')
        identity.rate(request)
        return accept_challenge(await body(request, ('challenge', 'code')), actor=actor)

    def accept_challenge(data, *, username=None, proof=None, actor=None):
        code, challenge = data.get('code'), data.get('challenge')
        if not isinstance(code, str) or not re.fullmatch('[0-9]{6}', code) or not isinstance(challenge, str) or not re.fullmatch('[A-Za-z0-9_-]{43}', challenge):
            identity.fail(422, 'invalid_code', '请输入本次注册邮件中的六位验证码。')
        key = hashlib.sha256(challenge.encode()).digest()
        now = identity.clock()
        with store.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            pending = db.execute('SELECT * FROM registration_codes WHERE challenge_hash=? AND delivered=1 AND issued>? AND attempts<? AND session_scope IS ?',
                                 (key, now-CODE_TTL, MAX_ATTEMPTS, actor['token_hash'] if actor else None)).fetchone()
            if pending and hmac.compare_digest(pending['code_hash'], code_digest(challenge, code)):
                if db.execute('SELECT 1 FROM registration_emails WHERE email=?', (pending['email'],)).fetchone():
                    identity.fail(409, 'email_taken', '此邮箱已经注册，请登录。')
                if actor:
                    account = actor['subject']
                    active = db.execute('SELECT 1 FROM console_sessions s JOIN console_passwords p ON p.account=s.subject AND p.epoch=s.epoch AND p.enabled=1 WHERE s.token_hash=? AND s.expires>?',
                                        (actor['token_hash'], now)).fetchone()
                    if not active:
                        identity.fail(401, 'console_login_required', '请重新登录后验证。')
                    if db.execute('SELECT 1 FROM registration_emails WHERE account=?', (account,)).fetchone():
                        identity.fail(409, 'account_email_already_bound', '当前账号已绑定邮箱。')
                else:
                    if db.execute('SELECT 1 FROM identity_accounts WHERE name=?', (username,)).fetchone():
                        identity.fail(409, 'username_taken', '用户名已被使用，请选择其他用户名。')
                    account = secrets.token_hex(16)
                    db.execute('INSERT INTO identity_accounts VALUES(?,?,?)', (account, username, now))
                    db.execute('INSERT INTO console_passwords VALUES(?,?,?,1,1)', (account, username, password_hash(proof)))
                db.execute('INSERT INTO registration_emails VALUES(?,?)', (pending['email'], account))
                db.execute('DELETE FROM registration_codes WHERE email=?', (pending['email'],))
                return {'email': pending['email']} if actor else {'activated': True}
            if pending:
                db.execute('UPDATE registration_codes SET attempts=attempts+1 WHERE challenge_hash=?', (key,))
        identity.fail(422, 'invalid_code', '验证码无效、已过期或尝试次数已用完。')
