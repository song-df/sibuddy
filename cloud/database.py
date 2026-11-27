"""SQLite storage shared by both cloud editions."""
from contextlib import contextmanager
from pathlib import Path
import sqlite3


class AccountStore:
    def __init__(self, directory):
        self.directory = Path(directory)
        self.directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.path = self.directory / "ciphertext.sqlite3"
        self.path.touch(mode=0o600, exist_ok=True)
        self.path.chmod(0o600)

    def _raw_connect(self):
        """返回原始连接（调用方负责 close）。仅供 connect() 与需要手动控制生命周期的场景。"""
        db = sqlite3.connect(self.path, timeout=15)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA secure_delete=ON")
        return db

    @contextmanager
    def connect(self):
        # 与 sqlite3 连接自身的 with 语义一致（成功提交/异常回滚），
        # 额外保证退出即 close：Windows 下不关闭会锁住库文件（WinError 32）。
        db = self._raw_connect()
        try:
            yield db
            db.commit()
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()
