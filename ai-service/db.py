import sqlite3
import os

DB_PATH = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'server', 'data', 'restaurant.db'))

def get_db_connection():
    # URI with mode=ro for read-only real-time reads alongside Node SQLite WAL
    conn = sqlite3.connect(f"file:{DB_PATH}?mode=ro", uri=True, timeout=5.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn
