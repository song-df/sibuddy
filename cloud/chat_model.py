"""Chat completions for a user-supplied HTTPS model."""

import json
from urllib.parse import urlsplit

import httpx
from shared.remote_model import model_url

MAX_OUTPUT = 1024 * 1024
SYSTEM_PROMPT = '你是AI拍档。只使用这次问题提供的信息。此对话无法查询电脑资料或附件；需要这些信息时请说明。'


class Fallback:
    def __init__(self, profile):
        self.base = profile['base_url'].rstrip('/')
        self.model = profile['model'].strip()
        self.key = profile['api_key']
        if self.base:
            parsed = urlsplit(self.base)
            if (parsed.scheme != 'https' or not parsed.hostname or parsed.username is not None
                    or parsed.query or parsed.fragment or any(c.isspace() for c in self.base) or '\\' in self.base):
                raise ValueError('Cloud model endpoint must be a configured HTTPS base URL')
        self.enabled = bool(self.base and self.model and self.key)

    def generate(self, text, *, history=()):
        if not self.enabled:
            return {'status': 'failed', 'assistant': '问话已暂存。电脑节点暂时无法提供模型，云端也没有配置独立备用模型。'}
        try:
            with httpx.Client(timeout=httpx.Timeout(90, connect=5), trust_env=False, follow_redirects=False) as client:
                prompt = SYSTEM_PROMPT if not history else SYSTEM_PROMPT.replace('这次问题提供的信息', '当前对话提供的信息')
                messages = [{'role': 'system', 'content': prompt}, *history, {'role': 'user', 'content': text}]
                url, headers, extensions = self.request_target()
                with client.stream('POST', url, headers=headers, extensions=extensions,
                                   json={'model': self.model, 'messages': messages, 'stream': False}) as response:
                    if response.status_code != 200:
                        messages = {400:'请求参数未被接受',401:'Key 验证失败',403:'Key 或来源未获授权',
                                    404:'接口或模型不存在',429:'额度或速率受限',503:'上游服务暂不可用'}
                        message = messages.get(response.status_code,'服务返回错误')
                        return {'status':'failed','assistant':f'模型服务 HTTP {response.status_code}，{message}。'}
                    raw = bytearray()
                    for chunk in response.iter_bytes():
                        if len(raw) + len(chunk) > 16 * MAX_OUTPUT:
                            raise ValueError()
                        raw.extend(chunk)
            result = json.loads(raw)
            choice = result['choices'][0]
            usage = result.get('usage') or {}
            tokens = usage.get('total_tokens') if isinstance(usage, dict) else None
            answer = choice['message']['content']
            if choice.get('finish_reason') == 'length' or not isinstance(answer, str) or not answer.strip() or len(answer.encode()) > MAX_OUTPUT:
                raise ValueError()
            return {'status': 'generated', 'assistant': answer, 'model': self.model[:128], 'route': 'third_party',
                    **({'tokens': tokens} if type(tokens) is int and 0 <= tokens <= 2**31-1 else {})}
        except (httpx.HTTPError, OSError, UnicodeError, ValueError, TypeError, IndexError, KeyError):
            return {'status': 'unknown', 'assistant': '第三方模型结果未确认，未自动重发。'}

    def request_target(self):
        headers = {'Authorization': 'Bearer ' + self.key}
        import ipaddress
        import socket
        parsed = model_url(self.base)
        if parsed is None:
            raise ValueError('Invalid model URL')
        host = parsed.hostname
        addresses = [ipaddress.ip_address(entry[4][0]) for entry in
                     socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)]
        if not addresses or any(not address.is_global or address.is_multicast or
                                getattr(address, 'ipv4_mapped', None) is not None for address in addresses):
            raise ValueError('Model endpoint must resolve to public addresses')
        address = next((a for a in addresses if a.version == 4), addresses[0])
        authority = str(address) if address.version == 4 else f'[{address}]'
        # Connect to the checked address, while TLS still validates the original model hostname.
        return f'https://{authority}{parsed.path}/chat/completions', dict(headers, Host=host), {'sni_hostname': host}
