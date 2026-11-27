"""Independent, domain-separated cloud login verifiers; never vault credentials."""
from .cloud_name import NAME

import base64
import hashlib
import hmac
import secrets

from cryptography.hazmat.primitives.kdf.scrypt import Scrypt


def login_proof(username, password):
    key = hashlib.pbkdf2_hmac('sha256', password.encode(), f'{NAME}-cloud-login-v1\0'.encode()+username.encode(), 600000, 32)
    return 'cloud-login-v1.'+base64.urlsafe_b64encode(key).decode().rstrip('=')


def decode(value):
    return base64.b64decode(value, altchars=b'-_', validate=True)


def valid_verifier(value):
    try:
        kind, salt, result = value.split('.')
        return kind == 'cloud-scrypt-v1' and len(decode(salt)) == 16 and len(decode(result)) == 32
    except (ValueError, TypeError, AttributeError):
        return False


def derive(password, salt):
    return Scrypt(salt=salt, length=32, n=32768, r=8, p=1).derive(f'{NAME}-cloud-login-v1\0'.encode()+password.encode())


def password_hash(password):
    salt = secrets.token_bytes(16)
    return 'cloud-scrypt-v1.'+base64.urlsafe_b64encode(salt).decode()+'.'+base64.urlsafe_b64encode(derive(password, salt)).decode()


def check_password(password, value):
    if not isinstance(password, str) or not 1 <= len(password) <= 128 or not valid_verifier(value):
        return False
    _, salt, expected = value.split('.')
    return hmac.compare_digest(derive(password, decode(salt)), decode(expected))
