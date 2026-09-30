"""Создаёт набор PDF для тестов сервера и интерфейса. Запуск из корня проекта командой
services/.venv/bin/python tests/fixtures/make_fixtures.py
"""

from pathlib import Path

import pymupdf

OUT = Path(__file__).parent
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"


def _page(doc: pymupdf.Document, lines: list[str]) -> pymupdf.Page:
    page = doc.new_page(width=595, height=842)  # A4
    page.insert_font(fontname="dejavu", fontfile=FONT)
    y = 72
    for line in lines:
        size = 20 if line.startswith("#") else 12
        page.insert_text((72, y), line.lstrip("# "), fontname="dejavu", fontsize=size)
        y += size * 1.8
    return page


def sample() -> None:
    """Основной образец для просмотрщика с тремя страницами, кириллицей и оглавлением."""
    doc = pymupdf.open()
    _page(doc, ["# Глава 1. Введение", "Hello world. Это тестовый документ PDFUtil.", "Первая страница."])
    _page(doc, ["# Глава 2. Условия", "Вторая страница с текстом для поиска: договор.", "Срок действия договора — 12 месяцев."])
    _page(doc, ["# Глава 3. Подписи", "Третья страница."])
    doc.set_toc([[1, "Глава 1. Введение", 1], [1, "Глава 2. Условия", 2], [2, "Срок", 2], [1, "Глава 3. Подписи", 3]])
    doc.set_metadata({"title": "Тестовый документ", "author": "PDFUtil"})
    doc.subset_fonts()
    doc.save(OUT / "sample.pdf", garbage=4, deflate=True)


def compare_pair() -> None:
    """Две редакции договора. В B число 10 заменено на 15, добавлены предложение и страница, цена
    набрана крупнее и красным, а квадратный штамп заменён круглым.
    """
    a = pymupdf.open()
    p = _page(a, ["# Договор поставки", "Поставщик обязуется передать товар в срок 10 дней.", "Цена товара составляет 1000 рублей."])
    p.draw_rect(pymupdf.Rect(400, 600, 500, 700), color=(0, 0, 0.8), width=3)
    _page(a, ["# Ответственность", "Стороны несут ответственность согласно закону."])
    a.subset_fonts()
    a.save(OUT / "compare_a.pdf", garbage=4, deflate=True)

    b = pymupdf.open()
    p = _page(b, ["# Договор поставки", "Поставщик обязуется передать товар в срок 15 дней.", "Цена товара составляет"])
    p.insert_text((260, 144), "1000 рублей.", fontname="dejavu", fontsize=14, color=(0.8, 0, 0))
    p.insert_text((72, 165.6), "Доставка оплачивается покупателем.", fontname="dejavu", fontsize=12)
    p.draw_circle((450, 650), 50, color=(0, 0, 0.8), width=3)
    _page(b, ["# Приложение", "Спецификация товара."])
    _page(b, ["# Ответственность", "Стороны несут ответственность согласно закону."])
    b.subset_fonts()
    b.save(OUT / "compare_b.pdf", garbage=4, deflate=True)


def scan() -> None:
    """Страница без текстового слоя с небольшим наклоном для проверки OCR."""
    src = pymupdf.open()
    _page(src, ["# Акт приёмки", "Работы выполнены в полном объёме.", "Invoice number 12345"])
    pix = src[0].get_pixmap(dpi=200, matrix=pymupdf.Matrix(1, 1).prerotate(1.5), alpha=False, colorspace="gray")
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_image(page.rect, stream=pix.tobytes("png"))
    doc.save(OUT / "scan.pdf", deflate=True)


def _radio_group(doc: pymupdf.Document, page: pymupdf.Page, name: str, options: list[tuple[str, int]], selected: str) -> None:
    """Создаём группу переключателей из объектов PDF с родительским полем и виджетом для каждого
    варианта.
    """
    parent = doc.get_new_xref()
    kids = []
    for state, y in options:
        on = doc.get_new_xref()
        doc.update_object(on, "<<>>")
        doc.update_stream(on, b"0 0 1 rg 3 3 8 8 re f", new=True)
        kid = doc.get_new_xref()
        current = state if state == selected else "Off"
        doc.update_object(
            kid,
            f"<</Type/Annot/Subtype/Widget/Parent {parent} 0 R/Rect[72 {842 - y - 14} 86 {842 - y}]"
            f"/P {page.xref} 0 R/F 4/AS/{current}/MK<</BG[1 1 1]/BC[0 0 0]>>/AP<</N<</{state} {on} 0 R>>>>>>",
        )
        kids.append(kid)
    doc.update_object(
        parent,
        f"<</FT/Btn/Ff 49152/T({name})/V/{selected}/TU(Способ доставки)/Kids[{' '.join(f'{k} 0 R' for k in kids)}]>>",
    )
    annots = doc.xref_get_key(page.xref, "Annots")[1].strip("[]")
    doc.xref_set_key(page.xref, "Annots", f"[{annots} {' '.join(f'{k} 0 R' for k in kids)}]")
    form = doc.xref_get_key(doc.pdf_catalog(), "AcroForm")
    form_xref = int(form[1].split()[0]) if form[0] == "xref" else doc.pdf_catalog()
    key = "Fields" if form[0] == "xref" else "AcroForm/Fields"
    fields = doc.xref_get_key(form_xref, key)[1].strip("[]")
    doc.xref_set_key(form_xref, key, f"[{fields} {parent} 0 R]")


def structure() -> None:
    """Образец для инспектора структуры содержит встроенное подмножество шрифта и стандартный
    невстроенный шрифт, все виды полей, вложение, слой, сценарий документа и изображение.
    """
    doc = pymupdf.open()
    page = _page(doc, ["# Анкета", "Заполните поля ниже."])  # Встроенное подмножество DejaVu
    page.insert_text((72, 140), "Standard Helvetica, not embedded", fontname="helv", fontsize=11)

    def field(kind, name, rect, **kw):
        w = pymupdf.Widget()
        w.field_type = kind
        w.field_name = name
        w.rect = pymupdf.Rect(rect)
        for k, v in kw.items():
            setattr(w, k, v)
        page.add_widget(w)

    field(pymupdf.PDF_WIDGET_TYPE_TEXT, "full_name", (72, 170, 300, 190), field_value="Иван Петров",
          text_font="Helv", text_fontsize=11, text_color=(0, 0, 0.6), text_maxlen=40,
          field_flags=pymupdf.PDF_FIELD_IS_REQUIRED, field_label="Фамилия и имя")
    field(pymupdf.PDF_WIDGET_TYPE_TEXT, "comment", (72, 200, 300, 260), field_value="",
          text_font="TiRo", text_fontsize=0, field_flags=pymupdf.PDF_TX_FIELD_IS_MULTILINE)
    field(pymupdf.PDF_WIDGET_TYPE_TEXT, "id", (320, 170, 420, 190), field_value="A-001",
          field_flags=pymupdf.PDF_FIELD_IS_READ_ONLY, text_font="Cour", text_fontsize=9)
    field(pymupdf.PDF_WIDGET_TYPE_CHECKBOX, "agree", (72, 280, 86, 294), field_value=True)
    field(pymupdf.PDF_WIDGET_TYPE_COMBOBOX, "city", (320, 280, 450, 298), choice_values=["Москва", "Казань", "Самара"],
          field_value="Казань", text_font="Helv", text_fontsize=10)
    field(pymupdf.PDF_WIDGET_TYPE_LISTBOX, "tags", (320, 310, 450, 370), choice_values=["A", "B", "C"], field_value="B")

    _radio_group(doc, page, "delivery", [("courier", 310), ("pickup", 330)], selected="pickup")

    xref = doc.add_ocg("Водяной знак", on=False)
    page.insert_text((72, 700), "Hidden layer text", fontname="helv", fontsize=9, oc=xref)
    image = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 40, 32), False)
    image.set_rect(image.irect, (80, 130, 200))
    page.insert_image(pymupdf.Rect(400, 600, 500, 680), pixmap=image)
    doc.embfile_add("readme.txt", "Вложение".encode(), filename="readme.txt", desc="Пример вложения")
    js = doc.get_new_xref()
    doc.update_object(js, "<</S/JavaScript/JS(app.alert('hi'))>>")
    names = doc.get_new_xref()
    doc.update_object(names, f"<</Names[(greeting) {js} 0 R]>>")
    cat = doc.pdf_catalog()
    existing = doc.xref_get_key(cat, "Names")
    if existing[0] == "xref":
        doc.xref_set_key(int(existing[1].split()[0]), "JavaScript", f"{names} 0 R")
    elif existing[0] == "dict":
        doc.xref_set_key(cat, "Names/JavaScript", f"{names} 0 R")  # Сохраняем EmbeddedFiles.
    else:
        doc.xref_set_key(cat, "Names", f"<</JavaScript {names} 0 R>>")
    page.insert_text((72, 760), "https://pdfutil.example", fontname="helv", fontsize=10, color=(0, 0, 1))
    page.insert_link({"kind": pymupdf.LINK_URI, "from": pymupdf.Rect(72, 750, 200, 763), "uri": "https://pdfutil.example"})
    back = doc.new_page(width=595, height=842)
    back.insert_text((72, 72), "Page two", fontname="helv", fontsize=12)
    page = doc[0]  # При добавлении страницы прежние объекты Page становятся недействительными.
    page.insert_link({"kind": pymupdf.LINK_GOTO, "from": pymupdf.Rect(72, 770, 200, 783), "page": 1})
    doc.set_metadata({"title": "Структура", "author": "PDFUtil", "producer": "PyMuPDF"})
    doc.subset_fonts()
    doc.save(OUT / "structure.pdf", garbage=3, deflate=True)


def color() -> None:
    """Образец для проверки цвета с изображением AdobeRGB и заливкой на основе ICC, плашечным цветом
    Separation, текстом DeviceCMYK и условиями вывода OutputIntent по образцу PDF/A.
    """
    import pikepdf

    icc_rgb = Path("/usr/share/color/icc/colord/AdobeRGB1998.icc").read_bytes()
    icc_gray = Path("/usr/share/color/icc/colord/Gray.icc").read_bytes() if Path("/usr/share/color/icc/colord/Gray.icc").exists() else None
    doc = pymupdf.open()
    page = _page(doc, ["# Цвет", "Изображение с профилем AdobeRGB, плашечный цвет и CMYK."])
    image = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 60, 45), False)
    image.set_rect(image.irect, (80, 130, 200))
    page.insert_image(pymupdf.Rect(72, 150, 272, 300), pixmap=image)
    page.insert_text((72, 340), "DeviceCMYK text", fontname="helv", fontsize=12, color=(0, 1, 1, 0))
    doc.save(OUT / "color-tmp.pdf", garbage=3, deflate=True)
    doc.close()

    with pikepdf.open(OUT / "color-tmp.pdf") as pdf:
        p = pdf.pages[0]
        icc = pdf.make_stream(icc_rgb, N=3, Alternate=pikepdf.Name.DeviceRGB)
        # Задаём изображению цветовое пространство на основе ICC.
        for _, xobj in p.Resources.XObject.items():
            if xobj.get("/Subtype") == pikepdf.Name.Image:
                xobj.ColorSpace = pikepdf.Array([pikepdf.Name.ICCBased, icc])
        # Рисуем плашечный цвет Separation с преобразованием оттенка в CMYK и заливку на основе ICC.
        tint = pdf.make_stream(b"{dup 0.8 mul exch dup 0.2 mul exch dup 0 mul exch 0.1 mul}", FunctionType=4, Domain=[0, 1], Range=[0, 1, 0, 1, 0, 1, 0, 1])
        sep = pikepdf.Array([pikepdf.Name.Separation, pikepdf.Name("/PANTONE 300 C"), pikepdf.Name.DeviceCMYK, tint])
        cs = p.Resources.get("/ColorSpace", pikepdf.Dictionary())
        cs["/CS0"] = pikepdf.Array([pikepdf.Name.ICCBased, icc])
        cs["/Spot"] = sep
        p.Resources.ColorSpace = cs
        extra = pdf.make_stream(b"q /Spot cs 1 scn 320 150 150 60 re f /CS0 cs 0.2 0.5 0.8 sc 320 230 150 60 re f Q")
        p.Contents = pikepdf.Array([*(p.Contents if isinstance(p.Contents, pikepdf.Array) else [p.Contents]), extra])
        # Условия вывода в формате PDF/A.
        oi = pdf.make_indirect(pikepdf.Dictionary(Type=pikepdf.Name.OutputIntent, S=pikepdf.Name.GTS_PDFA1,
                                                  OutputConditionIdentifier=pikepdf.String("AdobeRGB1998"),
                                                  Info=pikepdf.String("Adobe RGB (1998)"), DestOutputProfile=icc))
        pdf.Root.OutputIntents = pikepdf.Array([oi])
        if icc_gray:
            g = pdf.make_stream(icc_gray, N=1, Alternate=pikepdf.Name.DeviceGray)
            cs["/CS1"] = pikepdf.Array([pikepdf.Name.ICCBased, g])
        pdf.docinfo["/Title"] = "Цвет"
        pdf.save(OUT / "color.pdf")
    (OUT / "color-tmp.pdf").unlink()


def facsimile() -> None:
    """Имитация отсканированной подписи с синими штрихами на непрозрачном белом фоне и круглой печати.
    """
    import math

    from PIL import Image, ImageDraw

    im = Image.new("RGB", (600, 220), "white")
    d = ImageDraw.Draw(im)
    pts = [(40 + i, 120 + int(60 * math.sin(i / 25) * math.cos(i / 90))) for i in range(0, 520, 2)]
    d.line(pts, fill=(26, 47, 128), width=6)
    d.line([(80, 60), (200, 180)], fill=(26, 47, 128), width=5)
    im.save(OUT / "signature.png")
    im2 = Image.new("RGB", (400, 400), "white")
    d2 = ImageDraw.Draw(im2)
    d2.ellipse([10, 10, 390, 390], outline=(40, 70, 170), width=8)
    d2.ellipse([60, 60, 340, 340], outline=(40, 70, 170), width=4)
    d2.text((150, 185), "ООО", fill=(40, 70, 170))
    im2.save(OUT / "seal.jpg", quality=92)


def skewed() -> None:
    """Три страницы скана без текстового слоя с разрешением 150 точек на дюйм. Наклоны первых двух
    составляют 2,5° и −1,5°, последняя ровная.
    """
    from PIL import Image, ImageDraw, ImageFont

    font = ImageFont.truetype(FONT, 28)
    pages = []
    for angle in (2.5, -1.5, 0.0):
        im = Image.new("L", (1240, 1754), 255)
        d = ImageDraw.Draw(im)
        for i in range(34):
            d.text((120, 120 + i * 44), f"Строка {i + 1}: договор поставки, пункт {i + 1}.{(i * 7) % 9 + 1}, условия и сроки оплаты", font=font, fill=0)
        pages.append(im.rotate(angle, resample=Image.BICUBIC, fillcolor=255).convert("1"))
    pages[0].save(OUT / "skewed.pdf", save_all=True, append_images=pages[1:], resolution=150)


def blanks() -> None:
    """Пять страниц скана — текст, пустая с пылью, текст, белая и пустая с тенью сканера."""
    import random

    from PIL import Image, ImageDraw, ImageFont

    font = ImageFont.truetype(FONT, 28)
    rnd = random.Random(7)

    def text(n: int) -> Image.Image:
        im = Image.new("L", (1240, 1754), 250)
        d = ImageDraw.Draw(im)
        for i in range(12):
            d.text((120, 160 + i * 60), f"Лист {n}, строка {i + 1}: текст на странице", font=font, fill=20)
        return im

    dusty = Image.new("L", (1240, 1754), 248)
    for _ in range(400):
        dusty.putpixel((rnd.randrange(80, 1160), rnd.randrange(80, 1674)), rnd.randrange(0, 90))
    white = Image.new("L", (1240, 1754), 255)
    shadow = Image.new("L", (1240, 1754), 246)
    ImageDraw.Draw(shadow).rectangle([0, 0, 50, 1754], fill=60)
    pages = [text(1), dusty, text(2), white, shadow]
    pages[0].save(OUT / "blanks.pdf", save_all=True, append_images=pages[1:], resolution=150)


def shaded() -> None:
    """Текст на белых прямоугольниках, как при экспорте заливки полей Word. После отрисовки должен
    выглядеть как обычный текст.
    """
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    for i, line in enumerate(["Направление подготовки: 09.04.01 Информатика", "Руководитель: Иванов И. И.", "Дата: «……» мая 2026 г."]):
        y = 120 + i * 40
        page.draw_rect(pymupdf.Rect(70, y - 14, 420, y + 5), color=None, fill=(1, 1, 1))
        page.insert_text((72, y), line, fontname="dejavu", fontfile=FONT, fontsize=12)
    doc.subset_fonts()
    doc.save(OUT / "shaded.pdf", garbage=4, deflate=True)


if __name__ == "__main__":
    sample()
    compare_pair()
    scan()
    structure()
    print("fixtures written to", OUT)
    color()
    facsimile()
    skewed()
    blanks()
    shaded()
