"""Импорт исходного формата Word: пронумерованные вопросы, '+' и списки '-'."""
import argparse
import json
import re
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
MINUS = {"-", "−", "–", "—"}


def extract(source):
    with ZipFile(source) as archive:
        document = ET.fromstring(archive.read("word/document.xml"))
        numbering = ET.fromstring(archive.read("word/numbering.xml"))
    levels = {
        group.get(W + "abstractNumId"): {
            level.get(W + "ilvl"): (
                level.find(W + "numFmt").get(W + "val"),
                level.find(W + "lvlText").get(W + "val"),
            )
            for level in group.findall(W + "lvl")
        }
        for group in numbering.findall(W + "abstractNum")
    }
    lists = {
        item.get(W + "numId"): levels[item.find(W + "abstractNumId").get(W + "val")]
        for item in numbering.findall(W + "num")
    }
    questions = []
    option = None
    for line, paragraph in enumerate(document.iter(W + "p"), 1):
        content = "".join(
            node.text or "" if node.tag == W + "t" else
            "\n" if node.tag == W + "br" else
            "\t" if node.tag == W + "tab" else ""
            for node in paragraph.iter()
        ).strip()
        if not content:
            continue
        num = paragraph.find(f"{W}pPr/{W}numPr")
        fmt, marker = None, None
        if num is not None:
            number = num.find(W + "numId").get(W + "val")
            level = num.find(W + "ilvl").get(W + "val")
            fmt, marker = lists[number][level]
        if fmt == "decimal":
            questions.append({"id": len(questions) + 1, "text": content, "options": [], "correct": []})
            option = None
            continue
        if not questions:
            if num is not None or content[0] in MINUS | {"+"}:
                raise ValueError(f"Вариант перед первым вопросом, абзац {line}")
            continue
        inline = re.match(r"^([+\-−–—])\s*(.+)$", content, re.S)
        if inline or marker in MINUS:
            question = questions[-1]
            option = inline[2] if inline else content
            if inline and inline[1] == "+":
                question["correct"].append(len(question["options"]))
            question["options"].append(option)
        elif fmt is None and option is None:
            questions[-1]["text"] += " " + content
        elif fmt is None and option is not None:
            # Принудительный перенос Word внутри одного нумерованного варианта.
            option += ("" if option.endswith("-") else " ") + content
            questions[-1]["options"][-1] = option
        else:
            raise ValueError(f"Неизвестный формат, абзац {line}")
    if not questions:
        raise ValueError("В документе нет вопросов")
    for question in questions:
        if len(question["options"]) < 2 or not question["correct"]:
            raise ValueError(f"Проверьте варианты и ключ вопроса № {question['id']}")
    return questions


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--output", type=Path, default=Path("questions.json"))
    args = parser.parse_args()
    questions = extract(args.source)
    args.output.write_text(json.dumps(questions, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Вопросов: {len(questions)}. Вариантов: {sum(len(q['options']) for q in questions)}.")
