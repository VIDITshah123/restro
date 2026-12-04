import numpy as np
import pandas as pd


class Recommender:
    def __init__(self, get_db):
        self.get_db = get_db
        self.matrix = None
        self.item_index = {}
        self._last_signature = None
        try:
            self._ensure_fresh()
        except Exception as err:
            print(f"[AI Recommender] Deferring initial matrix build: {err}")

    def _is_pure_veg(self, cursor=None):
        close_after = False
        if cursor is None:
            conn = self.get_db()
            cursor = conn.cursor()
            close_after = True
        try:
            cursor.execute("SELECT value FROM restaurant_settings WHERE key = 'pure_veg'")
            row = cursor.fetchone()
            return str(row['value']).lower() == 'true' if row else False
        except Exception:
            return False
        finally:
            if close_after:
                conn.close()

    def _fetch_db_signature(self):
        conn = self.get_db()
        cursor = conn.cursor()
        try:
            pure_veg = 1 if self._is_pure_veg(cursor) else 0
            cursor.execute("""
                SELECT
                    (SELECT COUNT(*) FROM orders WHERE is_hidden = 0 AND COALESCE(status, '') != 'cancelled') AS ord_cnt,
                    (SELECT COALESCE(MAX(id), 0) FROM orders) AS ord_max,
                    (SELECT COUNT(*) FROM order_items) AS item_cnt,
                    (SELECT COUNT(*) FROM menu_items WHERE is_hidden = 0 AND is_available = 1) AS menu_cnt
            """)
            row = cursor.fetchone()
            return (tuple(row) + (pure_veg,)) if row else (0, 0, 0, 0, pure_veg)
        finally:
            conn.close()

    def _ensure_fresh(self):
        sig = self._fetch_db_signature()
        if sig != self._last_signature:
            self.build_matrix()
            self._last_signature = sig

    def build_matrix(self):
        conn = self.get_db()
        cursor = conn.cursor()
        try:
            pure_veg = self._is_pure_veg(cursor)
            veg_clause = "AND m.is_veg = 1" if pure_veg else ""
            cursor.execute(f"""
                SELECT oi.order_id, oi.menu_item_id
                FROM order_items oi
                JOIN orders o ON o.id = oi.order_id
                JOIN menu_items m ON m.id = oi.menu_item_id
                WHERE o.is_hidden = 0
                  AND COALESCE(o.status, '') != 'cancelled'
                  AND m.is_hidden = 0
                  AND m.is_available = 1
                  {veg_clause}
            """)
            rows = cursor.fetchall()
        finally:
            conn.close()

        if not rows:
            self.matrix = None
            self.item_index = {}
            return

        df = pd.DataFrame([tuple(r) for r in rows], columns=['order_id', 'item_id'])
        unique_items = sorted(df['item_id'].unique())
        self.item_index = {int(item): idx for idx, item in enumerate(unique_items)}

        n = len(unique_items)
        matrix = np.zeros((n, n), dtype=int)

        for _, group in df.groupby('order_id'):
            items = [int(x) for x in group['item_id'].tolist()]
            for i in range(len(items)):
                for j in range(len(items)):
                    if i != j:
                        xi = self.item_index[items[i]]
                        xj = self.item_index[items[j]]
                        matrix[xi][xj] += 1

        self.matrix = matrix

    def get_similar(self, cart_item_ids, exclude=None, top_n=3):
        exclude = exclude or []
        self._ensure_fresh()
        if self.matrix is None:
            return self.fallback(top_n, exclude)

        scores = np.zeros(len(self.item_index))
        for item_id in cart_item_ids:
            if item_id in self.item_index:
                idx = self.item_index[item_id]
                scores += self.matrix[idx]

        # Zero out cart items and excluded items
        for item_id in list(cart_item_ids) + list(exclude):
            if item_id in self.item_index:
                scores[self.item_index[item_id]] = 0

        top_indices = np.argsort(scores)[::-1][:top_n]
        index_to_item = {v: k for k, v in self.item_index.items()}
        results = [int(index_to_item[i]) for i in top_indices if scores[i] > 0]
        if not results:
            return self.fallback(top_n, exclude=list(cart_item_ids) + list(exclude))
        return results

    def frequently_ordered_with(self, item_ids, top_n=3):
        return self.get_similar(item_ids, exclude=item_ids, top_n=top_n)

    def trending_today(self, top_n=5):
        conn = self.get_db()
        cursor = conn.cursor()
        try:
            pure_veg = self._is_pure_veg(cursor)
            veg_clause = "AND m.is_veg = 1" if pure_veg else ""
            cursor.execute(f"""
                SELECT oi.menu_item_id, SUM(oi.quantity) as total
                FROM order_items oi
                JOIN orders o ON o.id = oi.order_id
                JOIN menu_items m ON m.id = oi.menu_item_id
                WHERE o.is_hidden = 0
                  AND COALESCE(o.status, '') != 'cancelled'
                  AND m.is_hidden = 0
                  AND m.is_available = 1
                  {veg_clause}
                  AND o.placed_at >= datetime('now', '-24 hours')
                GROUP BY oi.menu_item_id
                ORDER BY total DESC
                LIMIT ?
            """, (top_n,))
            rows = cursor.fetchall()
            return [int(row['menu_item_id']) for row in rows]
        finally:
            conn.close()

    def fallback(self, top_n, exclude=None):
        exclude = list(exclude or [])
        conn = self.get_db()
        cursor = conn.cursor()
        try:
            pure_veg = self._is_pure_veg(cursor)
            veg_clause = "AND m.is_veg = 1" if pure_veg else ""
            placeholders = ','.join('?' for _ in exclude)
            exclude_clause = f"AND oi.menu_item_id NOT IN ({placeholders})" if exclude else ""
            query = f"""
                SELECT oi.menu_item_id, SUM(oi.quantity) as total
                FROM order_items oi
                JOIN orders o ON o.id = oi.order_id
                JOIN menu_items m ON m.id = oi.menu_item_id
                WHERE o.is_hidden = 0
                  AND COALESCE(o.status, '') != 'cancelled'
                  AND m.is_hidden = 0
                  AND m.is_available = 1
                  {veg_clause}
                  {exclude_clause}
                GROUP BY oi.menu_item_id
                ORDER BY total DESC
                LIMIT ?
            """
            params = tuple(exclude) + (top_n,) if exclude else (top_n,)
            cursor.execute(query, params)
            rows = cursor.fetchall()
            return [int(row['menu_item_id']) for row in rows]
        finally:
            conn.close()
