import numpy as np
import pandas as pd


class PeakHourPredictor:
    def __init__(self, get_db):
        self.get_db = get_db

    def predict_with_meta(self):
        conn = self.get_db()
        cursor = conn.cursor()
        try:
            cursor.execute("""
                SELECT
                  strftime('%w', o.placed_at, '+5 hours', '+30 minutes') as dow,
                  date(o.placed_at, '+5 hours', '+30 minutes') as order_date,
                  CAST(strftime('%H', o.placed_at, '+5 hours', '+30 minutes') AS INT) as hour,
                  COUNT(DISTINCT o.id) as order_count,
                  CAST((julianday('now', '+5 hours', '+30 minutes') - julianday(o.placed_at, '+5 hours', '+30 minutes')) / 7 AS INT) as weeks_ago
                FROM orders o
                WHERE o.is_hidden = 0
                  AND COALESCE(o.status, '') != 'cancelled'
                  AND o.placed_at >= datetime('now', '-84 days')
                GROUP BY dow, order_date, hour, weeks_ago
            """)
            rows = cursor.fetchall()
        finally:
            conn.close()

        zero_curve = [0] * 24

        if not rows:
            return {
                "hourlyVolume": zero_curve,
                "hasData": False,
                "sampleOrders": 0,
                "dayMatched": False,
            }

        df = pd.DataFrame([dict(r) for r in rows])
        df['weeks_ago'] = df['weeks_ago'].clip(lower=0)
        sample_orders = int(df['order_count'].sum())

        if sample_orders == 0:
            return {
                "hourlyVolume": zero_curve,
                "hasData": False,
                "sampleOrders": 0,
                "dayMatched": False,
            }

        # pandas dayofweek: Mon=0..Sun=6; SQLite %w: Sun=0..Sat=6 (evaluated in IST)
        ist_now = pd.Timestamp.utcnow().tz_convert('Asia/Kolkata') if pd.Timestamp.utcnow().tzinfo else pd.Timestamp.utcnow().tz_localize('UTC').tz_convert('Asia/Kolkata')
        current_dow_sqlite = str((ist_now.dayofweek + 1) % 7)
        day_df = df[df['dow'] == current_dow_sqlite].copy()
        day_matched = not day_df.empty

        if not day_matched:
            # Fall back to all real historical days rather than fabricated numbers
            day_df = df.copy()

        lambda_ = 0.3
        day_df['weight'] = np.exp(-lambda_ * day_df['weeks_ago'])
        day_df['weighted_count'] = day_df['order_count'] * day_df['weight']

        # Weight denominator spans all active dates included in day_df so sparse hours stay accurate
        active_dates = day_df[['order_date', 'weight']].drop_duplicates(subset=['order_date'])
        total_date_weight = float(active_dates['weight'].sum()) or 1.0

        raw_result = (
            day_df.groupby('hour')['weighted_count'].sum() / total_date_weight
        ).reindex(range(24), fill_value=0.0)

        # Light non-wrapping smoothing [0..23] without bleeding midnight/23h into each other
        values = raw_result.values.astype(float)
        smoothed = np.zeros(24, dtype=float)
        for i in range(24):
            left = values[i - 1] if i > 0 else 0.0
            right = values[i + 1] if i < 23 else 0.0
            smoothed[i] = (left * 0.2) + (values[i] * 0.6) + (right * 0.2)

        return {
            "hourlyVolume": np.round(smoothed, 1).tolist(),
            "hasData": True,
            "sampleOrders": sample_orders,
            "dayMatched": day_matched,
        }

    def predict(self):
        return self.predict_with_meta()["hourlyVolume"]
