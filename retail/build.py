"""Validate an exported dashboard CSV and generate SQLite KPI tables."""
import argparse
import csv
import sqlite3
from datetime import date
from pathlib import Path

FIELDS = ("id", "date", "region", "category", "product", "discount", "quantity", "sales", "profit")
SCHEMA = """
CREATE TABLE orders (
    id INTEGER PRIMARY KEY,
    date TEXT NOT NULL,
    region TEXT NOT NULL,
    category TEXT NOT NULL,
    product TEXT NOT NULL,
    discount REAL NOT NULL CHECK(discount >= 0 AND discount <= 1),
    quantity INTEGER NOT NULL CHECK(quantity > 0),
    sales INTEGER NOT NULL CHECK(sales >= 0),
    profit INTEGER NOT NULL
)
"""


def clean_rows(path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        if not set(FIELDS).issubset(reader.fieldnames or []):
            raise ValueError("Input must contain the dashboard CSV columns")
        seen = {}
        for line, row in enumerate(reader, start=2):
            try:
                order = (
                    int(row["id"]),
                    date.fromisoformat(row["date"]).isoformat(),
                    *(row[name].strip() for name in ("region", "category", "product")),
                    float(row["discount"]),
                    int(row["quantity"]),
                    int(row["sales"]),
                    int(row["profit"]),
                )
                if (
                    order[0] < 1
                    or not all(order[2:5])
                    or not 0 <= order[5] <= 1
                    or order[6] <= 0
                    or order[7] < 0
                ):
                    raise ValueError("Invalid field value")
                if order[0] in seen and seen[order[0]] != order:
                    raise ValueError("Conflicting rows share an order ID")
                seen[order[0]] = order
            except (ValueError, TypeError, AttributeError) as error:
                raise ValueError(f"CSV line {line}: {error}") from error
    return list(seen.values())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("database", type=Path)
    args = parser.parse_args()
    rows = clean_rows(args.input)
    queries = Path(__file__).with_name("metrics.sql").read_text(encoding="utf-8")
    with sqlite3.connect(args.database) as connection:
        connection.executescript("BEGIN; DROP VIEW IF EXISTS discount_kpis; DROP VIEW IF EXISTS category_kpis; DROP TABLE IF EXISTS orders;")
        connection.execute(SCHEMA)
        connection.executemany("INSERT INTO orders VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", rows)
        for query in queries.split(";"):
            if query.strip():
                connection.execute(query)
    print(f"{len(rows):,} unique valid orders loaded into {args.database}")


if __name__ == "__main__":
    main()
