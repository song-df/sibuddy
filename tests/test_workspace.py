"""Exercise the public source tree with a synthetic account and model response."""
import os
import tempfile
import json
import socket

import httpx
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from cloud.database import AccountStore
from cloud.cloud_name import NAME
from cloud.passwords import login_proof, password_hash
from cloud.sibuddy import create_app


class WorkspaceTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.store = AccountStore(folder.name)
        self.client = TestClient(create_app(folder.name), base_url='https://testserver')
        self.addCleanup(self.client.close)
        self.proof = login_proof('demo', 'fixture-password')
        with self.store.connect() as db:
            db.execute("INSERT INTO identity_accounts VALUES('owner','demo',0)")
            db.execute("INSERT INTO console_passwords VALUES('owner','demo',?,0,1)", (password_hash(self.proof),))
        self.path = '/api/v1/console/sibuddy'
        self.turn = {'id':'a'*32, 'text':'你好', 'history':[],
                     'profile':{'base_url':'https://model.example.org/v1', 'model':'demo', 'api_key':'test-key'}}

    def login(self):
        login = self.client.post('/api/v1/console/login', json={'username':'demo','proof':self.proof})
        self.assertEqual(login.status_code, 200, login.text)
        return {'X-CSRF-Token':login.json()['csrf_token']}

    def test_standalone_web_and_byok(self):
        self.assertEqual(self.client.get('/').status_code, 200)
        for path in ['/account','/sibuddy','/console.js','/console.css','/library.js','/shared-chat-ui.js']:
            self.assertEqual(self.client.get(path).status_code, 200)
        self.assertEqual(self.client.get(self.path+'/config').json()['login_domain'], NAME+'-cloud-login-v1')
        self.assertEqual(self.client.post(self.path+'/chat', json=self.turn).status_code, 401)
        headers = self.login()
        self.assertEqual(self.client.get(self.path+'/account').json(), {'edition':'basic','upgrades':False,'username':'demo'})
        self.assertEqual(self.client.post(self.path+'/chat', json=self.turn).status_code, 403)
        def provider(request):
            self.assertEqual(request.headers['Authorization'], 'Bearer test-key')
            self.assertEqual(request.headers['Host'], 'model.example.org')
            self.assertEqual(request.url.path, '/v1/chat/completions')
            self.assertEqual(json.loads(request.content)['messages'][-1]['content'], '你好')
            return httpx.Response(200, json={'choices':[{'message':{'content':'你好！'}}], 'usage':{'total_tokens':9}})

        transport = httpx.Client(transport=httpx.MockTransport(provider))
        with patch('cloud.chat_model.httpx.Client', return_value=transport), patch('socket.getaddrinfo',
                return_value=[(socket.AF_INET,socket.SOCK_STREAM,6,'',('93.184.216.34',443))]):
            response = self.client.post(self.path+'/chat', headers=headers, json=self.turn)
            self.assertEqual(response.json()['assistant'], '你好！')
            self.assertEqual(response.json()['tokens'], 9)
        with self.store.connect() as db:
            self.assertNotIn('test-key', '\n'.join(db.iterdump()))
        self.assertEqual(self.client.post('/api/v1/console/logout', headers=headers, json={}).status_code, 200)
        self.assertEqual(self.client.get(self.path+'/account').status_code, 401)

    def test_basic_cannot_use_platform_key_or_private_routes(self):
        headers = self.login()
        turn = dict(self.turn)
        del turn['profile']
        with patch.dict(os.environ, {NAME.upper()+'_CLOUD_MODEL_API_KEY':'platform-secret'}):
            self.assertEqual(self.client.post(self.path+'/chat', headers=headers, json=turn).status_code, 403)
        for path in ['/downloads/test.zip','/admin','/install','/api/v1/console/nodes']:
            self.assertEqual(self.client.get(path).status_code, 404)
        for path in [self.path+'/upgrade',self.path+'/guidance','/api/v1/identity/enroll']:
            self.assertEqual(self.client.post(path, headers=headers, json={}).status_code, 404)
