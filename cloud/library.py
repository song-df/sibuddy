"""Versioned, account-owned cloud memory. The service stores client-encrypted envelopes."""
import base64
import binascii
import json
import re

from fastapi import HTTPException, Request
from starlette.concurrency import run_in_threadpool

from .chat_model import Fallback
from shared.remote_model import model_url

PREFIX = '/api/v1/console/sibuddy/library'
MAX_ITEM = 6 * 1024 * 1024
ID = re.compile(r'[0-9a-f]{32}')
KINDS = {'memory', 'turn', 'profile', 'thread'}


def fail(status, code, message):
    raise HTTPException(status, {'code': code, 'message': message})


def binary(value, low, high):
    if not isinstance(value, str) or len(value) > 4 * ((high + 2) // 3):
        fail(422, 'invalid_envelope', '密文格式无效。')
    try:
        raw = base64.b64decode(value, validate=True)
    except (ValueError, binascii.Error):
        fail(422, 'invalid_envelope', '密文格式无效。')
    if not low <= len(raw) <= high:
        fail(422, 'invalid_envelope', '密文长度无效。')
    return raw


class AccountLibrary:
    def __init__(self, store):
        self.store = store
        with store.connect() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS library_vaults(
                    owner TEXT PRIMARY KEY, envelope TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS library_items(
                    owner TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL,
                    revision INTEGER NOT NULL, sequence INTEGER NOT NULL, sealed BLOB NOT NULL,
                    PRIMARY KEY(owner,id), UNIQUE(owner,sequence));
                CREATE TABLE IF NOT EXISTS library_routes(
                    owner TEXT PRIMARY KEY, mode TEXT NOT NULL, node TEXT NOT NULL,
                    model TEXT NOT NULL, fallback TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS library_external_selection(
                    owner TEXT PRIMARY KEY, address TEXT NOT NULL, model TEXT NOT NULL);
            """)

    def policy(self, owner):
        with self.store.connect() as db:
            row = db.execute('SELECT mode,node,model,fallback FROM library_routes WHERE owner=?',(owner,)).fetchone()
        return dict(row) if row else {'mode':'own','node':'','model':'','fallback':''}

    def save(self, owner, item, allowed=KINDS):
        oid, kind, base = item.get('id'), item.get('kind'), item.get('base')
        if not isinstance(oid,str) or not ID.fullmatch(oid) or not isinstance(kind,str) or kind not in allowed or type(base) is not int or base < 0:
            fail(422,'invalid_item','条目标识、类型或版本无效。')
        sealed = binary(item.get('sealed'), 0, MAX_ITEM)
        if sealed and len(sealed)<28:
            fail(422,'invalid_item','加密条目不完整。')
        with self.store.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT * FROM library_items WHERE owner=? AND id=?',(owner,oid)).fetchone()
            if row and row['revision']==base+1 and row['kind']==kind and row['sealed']==sealed:
                return {'revision':row['revision'],'sequence':row['sequence']}
            if (row and (row['revision']!=base or row['kind']!=kind or not row['sealed'])) or (not row and (base or not sealed)):
                fail(409,'revision_conflict','条目已改变，请刷新核对。')
            used, count, seq = db.execute('SELECT coalesce(sum(length(sealed)),0),count(*),coalesce(max(sequence),0) FROM library_items WHERE owner=?',(owner,)).fetchone()
            if used-len(row['sealed'] if row else b'')+len(sealed)>256*1024*1024 or (not row and count>=50000):
                fail(413,'library_full','云端资料库容量已满。')
            db.execute('INSERT OR REPLACE INTO library_items VALUES(?,?,?,?,?,?)',(owner,oid,kind,base+1,seq+1,sealed))
            return {'revision':base+1,'sequence':seq+1}

    def changes(self,owner,after,kind=None):
        if after<0:
            fail(422,'invalid_cursor','同步位置无效。')
        query='SELECT * FROM library_items WHERE owner=? AND sequence>?'
        params=[owner,after]
        if kind:
            query+=' AND kind=?'
            params.append(kind)
        items=[]
        total=0
        with self.store.connect() as db:
            for row in db.execute(query+' ORDER BY sequence LIMIT 101',params):
                if len(items)>=100 or (items and total+len(row['sealed'])>MAX_ITEM):
                    return {'items':items,'more':True}
                total+=len(row['sealed'])
                items.append({k:row[k] for k in ('id','kind','revision','sequence')} |
                             {'sealed':base64.b64encode(row['sealed']).decode()})
        return {'items':items,'more':False}


def register(app, store, identity, session, body, editions=None):
    library=AccountLibrary(store)
    app.state.account_library=library

    @app.get(PREFIX)
    def status(request:Request):
        who=session(request,'user')['subject']
        with store.connect() as db:
            row=db.execute('SELECT envelope FROM library_vaults WHERE owner=?',(who,)).fetchone()
        rights = editions.status(who) if editions else {'edition':'basic'}
        nodes = app.state.library_nodes.available(who) if rights['edition']=='advanced' else []
        return {'owner':who,'nodes':nodes,'vault':json.loads(row[0]) if row else None,'policy':library.policy(who),
                'rights':rights, 'upgrades':editions is not None}

    @app.post(PREFIX+'/vault')
    async def initialize(request:Request):
        who=session(request,'user')['subject']
        data=await body(request,('salt','password','recovery'))
        for field, length in (('salt',16),('password',60),('recovery',60)):
            binary(data.get(field),length,length)
        with store.connect() as db:
            if not db.execute('INSERT OR IGNORE INTO library_vaults VALUES(?,?)',(who,json.dumps(data))).rowcount:
                fail(409,'vault_exists','资料库已建立，请解锁已有资料库。')
        return {'ok':True}

    @app.get(PREFIX+'/items')
    def changes(request:Request,after:int=0):
        return library.changes(session(request,'user')['subject'],after)

    @app.post(PREFIX+'/items')
    async def save(request:Request):
        who=session(request,'user')['subject']
        data=await body(request,('id','base','kind','sealed'),limit=MAX_ITEM*4//3+1024)
        return await run_in_threadpool(library.save,who,data)

    @app.post(PREFIX+'/policy')
    async def policy(request:Request):
        who=session(request,'user')['subject']
        data=await body(request,('mode','node','model','fallback','external'))
        mode=data.get('mode')
        node=model=fallback=''
        if mode!='own':
            if not editions: fail(403,'pro_required','该模型来源需要 Pro。')
            node,model,fallback=app.state.library_nodes.selection(who,data)
        external=data.get('external')
        if mode=='own' or fallback=='own':
            if not isinstance(external,dict) or not model_url(external.get('base_url')) or not isinstance(external.get('model'),str) or not 1<=len(external['model'])<=128:
                fail(422,'invalid_model','请选择允许使用的自备模型。')
        with store.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            db.execute('DELETE FROM library_external_selection WHERE owner=?',(who,))
            if mode=='own' or fallback=='own':
                db.execute('INSERT INTO library_external_selection VALUES(?,?,?)',(who,external['base_url'],external['model']))
            db.execute('INSERT OR REPLACE INTO library_routes VALUES(?,?,?,?,?)',(who,mode,node,model,fallback))
        return library.policy(who)

    @app.post(PREFIX+'/answer')
    async def answer(request:Request):
        who=session(request,'user')['subject']
        data=await body(request,('id','text','history','profile','source'),limit=256*1024)
        oid,prompt,history=data.get('id'),data.get('text'),data.get('history',[])
        if not isinstance(oid,str) or not ID.fullmatch(oid) or not isinstance(prompt,str) or not 1<=len(prompt)<=64000 or not isinstance(history,list) or len(history)>24 or any(not isinstance(m,dict) or set(m)!={'role','content'} or m['role'] not in ('user','assistant') or not isinstance(m['content'],str) for m in history):
            fail(422,'invalid_chat','消息或上下文无效。')
        rule=library.policy(who)
        source=data.get('source',rule['mode'])
        if source!=rule['mode'] and not (rule['mode']=='pc' and source==rule['fallback'] and source):
            fail(403,'model_not_allowed','账号没有允许该模型处理此次请求。')
        if source!='own':
            if not editions: fail(403,'pro_required','该模型来源需要 Pro。')
            return await app.state.library_nodes.process(who,rule,source,oid,prompt,history)
        profile=data.get('profile')
        if not isinstance(profile,dict) or not model_url(profile.get('base_url')) or not isinstance(profile.get('model'),str) or not 1<=len(profile['model'].strip())<=128 or not isinstance(profile.get('api_key'),str) or not re.fullmatch('[!-~]{1,2048}',profile['api_key']):
            fail(422,'invalid_profile','请先配置自己的模型服务。')
        with store.connect() as db:
            external=db.execute('SELECT address,model FROM library_external_selection WHERE owner=?',(who,)).fetchone()
        if not external or (profile['base_url'],profile['model'])!=tuple(external):
            fail(403,'model_not_allowed','请在账号设置中选中此次使用的模型。')
        result=await run_in_threadpool(Fallback(profile).generate,prompt,history=history)
        if result['status']!='generated':
            fail(502,'model_failed',result['assistant'])
        return result
    return library
