import argparse
import csv
import logging
from pathlib import Path

from docx import Document

logger = logging.getLogger("navigator115.examples")
ROOT = Path(__file__).resolve().parents[1]
CONTRACT = """ДОГОВОР № 17 от 20.11.2026
СИНТЕТИЧЕСКИЙ ПРИМЕР. Все данные вымышлены.
Поставщик: ООО Демо-поставка.
Покупатель: ООО Демо-покупатель.
Предмет: поставка тестового оборудования.
Сумма договора: 150000.00 RUB.
Оплата по платежу № 52 от 20.11.2026.
"""
ACT = """АКТ № 09 от 25.11.2026
СИНТЕТИЧЕСКИЙ ПРИМЕР. Все данные вымышлены.
По договору № 17 от 20.11.2026 выполнена поставка тестового оборудования.
Сумма: 150000.00 RUB.
Платёж № 52 от 20.11.2026.
Период: с 01.11.2026 по 30.11.2026.
"""
WRONG = """АКТ № 08 от 25.09.2026
СИНТЕТИЧЕСКИЙ ПРИМЕР С РАСХОЖДЕНИЕМ.
По договору № 17 от 01.09.2026 выполнены работы.
Сумма: 90000.00 RUB.
Платёж № 99 от 20.09.2026.
Период: с 01.09.2026 по 30.09.2026.
"""


def make_examples(font=None):
    out = ROOT / "examples"
    out.mkdir(exist_ok=True)
    for stem, text in [("contract-17", CONTRACT), ("act-november", ACT), ("act-wrong-period", WRONG)]:
        (out / (stem + ".txt")).write_text(text, encoding="utf-8")
        doc = Document()
        for line in text.splitlines():
            doc.add_paragraph(line)
        doc.save(out / (stem + ".docx"))
        if font:
            from reportlab.pdfbase import pdfmetrics
            from reportlab.pdfbase.ttfonts import TTFont
            from reportlab.pdfgen import canvas
            pdfmetrics.registerFont(TTFont("Example", str(font)))
            pdf = canvas.Canvas(str(out / (stem + ".pdf")))
            pdf.setTitle("Синтетический пример Навигатора-115")
            pdf.setFont("Example", 11)
            y = 790
            for line in text.splitlines():
                pdf.drawString(40, y, line)
                y -= 22
            pdf.save()
    with (out / "operations.csv").open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f, delimiter=";")
        writer.writerow(["external_id", "number", "date", "amount", "currency", "counterparty", "inn"])
        writer.writerow(["demo-52", "52", "2026-11-20", "150000.00", "RUB", "ООО Демо-поставка (синтетика)", ""])
        writer.writerow(["demo-99", "99", "2026-09-20", "90000.00", "RUB", "ООО Другой поставщик (синтетика)", ""])
    (out / "README.txt").write_text("Все примеры синтетические. contract-17 + act-november соответствуют проверяемым полям тестового дела. act-wrong-period демонстрирует расхождение. operations.csv содержит вымышленные операции. Никаких результатов реального пилота в наборе нет.\n", encoding="utf-8")
    logger.info("Синтетические примеры созданы: %s", out)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    parser = argparse.ArgumentParser()
    parser.add_argument("--pdf-font", type=Path, help="TTF с кириллицей. Для создания PDF дополнительно нужен reportlab.")
    make_examples(parser.parse_args().pdf_font)
