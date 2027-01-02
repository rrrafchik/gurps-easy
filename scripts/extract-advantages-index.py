#!/usr/bin/env python3
"""Extract the bilingual advantages index from the Russian Basic Set PDF.

The output is an inventory only; it does not infer full advantage mechanics.
Requires: pymupdf (fitz).
"""
import argparse
import json
from pathlib import Path
import fitz


def extract(pdf_path: Path) -> dict:
    doc = fitz.open(pdf_path)
    rows = []
    # Physical PDF pages 298–299; printed book pages 297–298.
    for pno in (297, 298):
        page = doc[pno]
        grouped = {}
        split = 307 if pno == 297 else 292
        for block in page.get_text("dict")["blocks"]:
            for line in block.get("lines", []):
                y = line["bbox"][1]
                if y < (225 if pno == 297 else 110) or y > 790:
                    continue
                for span in line["spans"]:
                    x, value = span["bbox"][0], span["text"].strip()
                    if value:
                        grouped.setdefault((round(y, 1), "L" if x < split else "R"), []).append((x, value))
        for (_, column), spans in sorted(grouped.items()):
            spans.sort()
            if pno == 297:
                bounds = (155, 222, 242, 265, 292) if column == "L" else (392, 461, 481, 504, 530)
            else:
                bounds = (140, 210, 230, 250, 275) if column == "L" else (380, 449, 465, 487, 516)
            b1, b2, b3, b4, b5 = bounds
            fields = [
                [v for x, v in spans if x < b1],
                [v for x, v in spans if b1 <= x < b2],
                [v for x, v in spans if b2 <= x < b3],
                [v for x, v in spans if b3 <= x < b4],
                [v for x, v in spans if b4 <= x < b5],
                [v for x, v in spans if x >= b5],
            ]
            if not all(fields):
                continue
            name, original, category, origin, cost, printed_page = [" ".join(f).strip() for f in fields]
            if name in {"Преимущество", "Список черт"} or original == "Advantage":
                continue
            rows.append({
                "name": name, "name_original": original,
                "category_code": category, "origin_code": origin,
                "listed_cost": cost, "source_page": printed_page,
                "index_pdf_page": pno + 1
            })
    doc.close()
    unique, seen = [], set()
    for row in rows:
        key = (row["name"].casefold(), row["name_original"].casefold())
        if key not in seen:
            seen.add(key)
            unique.append(row)
    if len(unique) != 120:
        raise ValueError(f"Expected 120 rows, extracted {len(unique)}; inspect PDF layout.")
    if any(not row["source_page"].isdigit() for row in unique):
        raise ValueError("A printed source page could not be extracted.")
    return {
        "schema_version": 1,
        "catalog": "GURPS Basic Set: Characters, Fourth Edition — Advantages index",
        "source_basis": {
            "primary": "Russian Basic Set: Characters; advantages index, printed pp. 297–298",
            "status": "index_inventory_not_mechanics_complete",
            "note": "Index inventory only. listed_cost preserves source notation; detailed mechanics require page-level verification."
        },
        "entries": unique
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("pdf", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    data = extract(args.pdf)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Extracted {len(data['entries'])} index rows -> {args.out}")


if __name__ == "__main__":
    main()
