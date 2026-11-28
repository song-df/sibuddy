"""Cloud + mobile workspace. Runs independently or alongside the private edition."""
from .cloud_name import NAME

import argparse
import getpass
import os
import re
import secrets
import time
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, RedirectResponse
from starlette.concurrency import run_in_threadpool

from .accounts import AccountContext, account_schema, register_accounts
from .chat_model import Fallback
from .database import AccountStore
from .passwords import login_proof, password_hash
from shared.remote_model import model_url

STATIC = Path(__file__).parent / 'static'
PREFIX = '/api/v1/console/sibuddy'


def console_page(enable_registration=None):
    html = (STATIC / 'console.html').read_text().replace('__LOGIN_DOMAIN__', NAME+'-cloud-login-v1')
    if enable_registration is None:
        enable_registration = os.getenv(NAME.upper()+'_REGISTRATION_ENABLED') == '1'
    if enable_registration:
        html = html.replace('<!-- registration -->', (STATIC / 'registration.html').read_text())
    return html


def register(app, identity, session, body, editions=None):
    @app.get('/sibuddy')
    def page():
        return RedirectResponse('/account', status_code=303)

    @app.get('/library.js')
    def library_script():
        return FileResponse(STATIC / 'library.js', media_type='text/javascript')

    @app.get(PREFIX + '/config')
    def config():
        return {'login_domain': f'{NAME}-cloud-login-v1', 'registration': os.getenv(f'{NAME.upper()}_REGISTRATION_ENABLED') == '1',
                'base_url': os.getenv('SIBUDDY_MODEL_BASE_URL', ''),
                'model': os.getenv('SIBUDDY_MODEL_NAME', '')}

    @app.get(PREFIX + '/account')
    def account(request: Request):
        user = session(request, 'user')
        rights = editions.status(user['subject']) if editions else {'edition': 'basic'}
        with identity.store.connect() as db:
            name=db.execute('SELECT name FROM identity_accounts WHERE id=?',(user['subject'],)).fetchone()
        return {**rights, 'username':name[0] if name else '', 'upgrades': editions is not None}

    @app.post(PREFIX + '/chat')
    async def chat(request: Request):
        user = session(request, 'user')
        rule = app.state.account_library.policy(user['subject'])
        data = await body(request, ('id', 'text', 'history', 'profile'), limit=128*1024)
        if rule['mode'] == 'pc' or (rule['mode']=='platform' and 'profile' in data):
            identity.fail(403, 'model_not_allowed', '请在工作台按所选模型发送。')
        text, history = data.get('text'), data.get('history', [])
        if (not isinstance(text, str) or not text.strip() or len(text) > 20000 or
                not isinstance(history, list) or len(history) > 24 or any(
                    not isinstance(row, dict) or set(row) != {'role','content'} or
                    row['role'] not in ('user','assistant') or not isinstance(row['content'], str)
                    for row in history)):
            identity.fail(422, 'invalid_chat', '请输入消息，或新建对话以缩短上下文。')
        if not re.fullmatch('[a-f0-9]{32}', str(data.get('id', ''))):
            identity.fail(422, 'invalid_id', '消息标识无效。')
        if 'profile' not in data:
            if editions is None or rule['mode']!='platform':
                identity.fail(403, 'model_key_required', '请填写自己的模型配置和 API Key。')
            return await run_in_threadpool(editions.chat, user['subject'], data['id'], text, history)
        profile = data['profile']
        if (not isinstance(profile, dict) or set(profile) != {'base_url', 'model', 'api_key'} or
                not model_url(profile.get('base_url')) or not isinstance(profile['model'], str)
                or not 1 <= len(profile['model'].strip()) <= 128 or not isinstance(profile['api_key'], str)
                or not re.fullmatch('[!-~]{1,2048}', profile['api_key'])):
            identity.fail(422, 'invalid_profile', '请填写公网 HTTPS 模型地址、模型名称和 API Key。')
        result = await run_in_threadpool(Fallback(profile).generate, text, history=history)
        if result['status'] != 'generated':
            identity.fail(502, 'model_failed', result['assistant'])
        return result


def create_app(data_dir=None):
    store = AccountStore(data_dir or os.getenv(f'{NAME.upper()}_CLOUD_DATA', '.runtime/sibuddy'))
    app = FastAPI(title='AI拍档基础版', docs_url=None, redoc_url=None, openapi_url=None)
    identity = AccountContext()
    body, session, *_ = register_accounts(app, store, identity)
    from .library import register as register_library
    register_library(app, store, identity, session, body)
    identity.store = store
    register(app, identity, session, body)

    @app.get('/account')
    def account_page():
        from fastapi.responses import HTMLResponse
        return HTMLResponse(console_page())

    @app.get('/api/v1/console/account')
    def account_info(request: Request):
        who = session(request, 'user')['subject']
        with store.connect() as db:
            name = db.execute('SELECT name FROM identity_accounts WHERE id=?',(who,)).fetchone()[0]
        return {'edition':'basic','username':name,'nodes':[]}

    for asset in ('console.js','console.css','brand.css','logo.png','qrcode.js','shared-chat-ui.js'):
        def resource(name):
            def serve():
                return FileResponse(STATIC / name)
            return serve
        app.add_api_route('/'+asset, resource(asset), methods=['GET'])
    app.add_api_route('/', lambda: RedirectResponse('/account'), methods=['GET'])

    @app.middleware('http')
    async def boundary(request, call_next):
        origin = request.headers.get('origin')
        if origin and request.method != 'GET' and origin != str(request.base_url).rstrip('/'):
            from fastapi.responses import Response
            return Response(status_code=403)
        response = await call_next(request)
        response.headers.update({'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
            'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
            'X-Content-Type-Options': 'nosniff'})
        return response
    return app


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='自建服务创建基础版账号')
    parser.add_argument('--username', required=True)
    parser.add_argument('--data-dir', default=os.getenv(f'{NAME.upper()}_CLOUD_DATA', '.runtime/sibuddy'))
    args = parser.parse_args()
    if not re.fullmatch(r'[\w.@+-]{3,64}', args.username):
        parser.error('用户名需为 3 到 64 个有效字符')
    password = getpass.getpass('登录密码（8–128 位）: ')
    if not 8 <= len(password) <= 128:
        parser.error('密码长度需为 8 到 128 位')
    store = AccountStore(args.data_dir)
    account_schema(store)
    with store.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        if db.execute('SELECT 1 FROM identity_accounts WHERE name=?', (args.username,)).fetchone():
            parser.error('用户名已存在')
        account = secrets.token_hex(16)
        db.execute('INSERT INTO identity_accounts VALUES(?,?,?)', (account, args.username, time.time()))
        db.execute('INSERT INTO console_passwords VALUES(?,?,?,1,1)',
                   (account, args.username, password_hash(login_proof(args.username, password))))
