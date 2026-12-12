from pathlib import Path
from urllib.parse import quote_plus

import pandas as pd

from database import get_connection, init_db

CSV_PATH = Path(__file__).resolve().parent / "data" / "skincare_products.csv"
REQUIRED_COLUMNS = ["name", "brand", "type", "ingredients", "country", "afterUse"]


def import_products_from_csv():
    print(f"Читаємо {CSV_PATH.name}...")
    df = pd.read_csv(CSV_PATH)

    missing = [col for col in REQUIRED_COLUMNS if col not in df.columns]
    if missing:
        raise ValueError(f"У CSV бракує колонок: {missing}")

    df = df.dropna(subset=["name"]).fillna("")

    products_data = [
        (row["name"].strip(), row["brand"], row["type"],
         row["ingredients"], row["country"], row["afterUse"])
        for _, row in df.iterrows()
    ]

    init_db()
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute("DELETE FROM products")
    cursor.executemany('''
        INSERT INTO products (name, brand, category, ingredients, country, effects)
        VALUES (?, ?, ?, ?, ?, ?)
    ''', products_data)

    conn.commit()
    conn.close()
    print(f"Успішно завантажено {len(products_data)} засобів у базу даних LUMI!")
    fill_product_details()


# Тип засобу з CSV → категорія LUMI (#188)
CATEGORY_BY_TYPE = {
    "Face Cleanser": "очищення", "Makeup Remover": "очищення", "Exfoliator": "очищення",
    "Toner": "тонер", "Essence": "тонер", "Emulsion": "тонер",
    "Serum": "сироватка", "Facial Treatment": "сироватка", "Oil": "сироватка",
    "General Moisturizer": "крем", "Day Moisturizer": "крем", "Night Moisturizer": "крем",
    "Eye Moisturizer": "крем", "Lip Moisturizer": "крем",
    "Sunscreen": "SPF", "Tanning": "SPF",
    "Wet Mask": "маска", "Sheet Mask": "маска", "Overnight Mask": "маска",
    "Lip Mask": "маска", "Eye Mask": "маска",
}

# Демо-ціни для прототипу: у CSV цін немає, тому кожен засіб детерміновано
# потрапляє в один із бюджетів питання 10 опитування (до 300 / 300–700 / 700–1500 / понад 1500 грн).
PRICE_RANGES = [(150, 300), (300, 700), (700, 1500), (1500, 2500)]


def demo_barcode(product_id: int) -> str:
    """EAN-13 з префіксом 200 (внутрішній діапазон магазинів, реальним товарам не видається)."""
    digits = f"200{product_id:09d}"
    total = sum(int(d) * (3 if i % 2 else 1) for i, d in enumerate(digits))
    return digits + str((10 - total % 10) % 10)


def demo_price(product_id: int) -> int:
    low, high = PRICE_RANGES[product_id % len(PRICE_RANGES)]
    step = (high - low) // 10
    return low + step * ((product_id * 7) % 10)


def fill_product_details():
    """Заповнює категорію, опис, штрихкод, ціну і посилання для засобів, де їх ще немає."""
    init_db()
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT id, name, brand, category, effects FROM products WHERE barcode IS NULL"
        ).fetchall()
        for row in rows:
            category = CATEGORY_BY_TYPE.get(row["category"], row["category"])
            if row["category"] not in CATEGORY_BY_TYPE and row["category"] not in CATEGORY_BY_TYPE.values():
                category = "інше"
            title = f"{row['brand'] or ''} {row['name']}".strip()
            conn.execute(
                """
                UPDATE products
                SET category = ?, description = ?, barcode = ?, price = ?, shop_url = ?
                WHERE id = ?
                """,
                (category, row["effects"] or None, demo_barcode(row["id"]), demo_price(row["id"]),
                 "https://www.google.com/search?q=" + quote_plus(f"{title} купити"), row["id"]),
            )
        conn.commit()
    finally:
        conn.close()
    if rows:
        print(f"Додано категорії, штрихкоди і ціни для {len(rows)} засобів.")


if __name__ == '__main__':
    import_products_from_csv()
