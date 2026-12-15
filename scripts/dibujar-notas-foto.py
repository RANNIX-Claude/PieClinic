# Dibuja cada nota de <carpeta>/notas.json como una FOTO de celular de una nota de venta llenada a mano (PNG), para probar
# VENTAS › Importar fotos de notas.   python scripts/dibujar-notas-foto.py <carpeta> [--limite N]
# Cada PNG lleva en el bloque de texto «pf-nota» lo que dice la nota (lo que leería una persona). La pantalla de importación lo usa
# SOLO en modo de prueba, sin llave de IA, y lo rotula así; una foto real no lo trae y se captura a mano o la lee la IA.
import json, math, os, random, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from PIL.PngImagePlugin import PngInfo

F = r"C:\Windows\Fonts"
def fuente(nombre, t):
    for n in nombre:
        try: return ImageFont.truetype(os.path.join(F, n), t)
        except OSError: pass
    return ImageFont.load_default()

IMPRESO = lambda t: fuente(["segoeuib.ttf", "arialbd.ttf"], t)
IMPRESO_N = lambda t: fuente(["segoeui.ttf", "arial.ttf"], t)
FOLIO = lambda t: fuente(["courbd.ttf", "cour.ttf"], t)
# Solo letras manuscritas con acentos y ñ (Nanum Pen no las trae y salen como cuadro).
MANOS = [lambda t: fuente(["Inkfree.ttf"], t), lambda t: fuente(["segoepr.ttf"], t)]
TINTAS = [(28, 46, 140), (20, 30, 90), (35, 35, 40), (25, 70, 160)]
MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]
MORADO = (110, 80, 160)

def num(v):
    v = float(v)
    return f"{v:,.0f}" if abs(v - round(v)) < 0.005 else f"{v:,.2f}"

def mano(img, xy, texto, f, tinta, rnd, giro=1.6, ancla="ls"):
    """Texto escrito a mano: una capa propia con leve giro y temblor."""
    if not texto: return
    w = int(f.getlength(texto)) + 40; h = int(f.size * 2.2)
    capa = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(capa)
    x = 10
    for ch in texto:  # temblor de la línea base letra por letra
        d.text((x, h * 0.62 + rnd.uniform(-1.4, 1.4)), ch, font=f, fill=tinta + (rnd.randint(215, 255),), anchor="ls")
        x += f.getlength(ch) * rnd.uniform(0.97, 1.04)
    capa = capa.rotate(rnd.uniform(-giro, giro), resample=Image.BICUBIC, expand=True)
    ox, oy = xy
    if ancla == "rs": ox -= capa.width - 20
    img.alpha_composite(capa, (int(ox), int(oy - capa.height * 0.62)))

def nota_papel(n, rnd):
    W, H = 900, 1240
    papel = Image.new("RGBA", (W, H), (250, 247, 236, 255))
    d = ImageDraw.Draw(papel)
    # encabezado impreso
    d.rectangle([0, 0, W, 150], fill=(246, 240, 252, 255))
    d.text((40, 30), "PIE CLINIC", font=IMPRESO(54), fill=MORADO)
    d.text((42, 92), "Podología · Ortopedia · Calzado especial", font=IMPRESO_N(22), fill=(120, 100, 150))
    d.text((W - 40, 34), n.get("titulo") or "NOTA DE VENTA", font=IMPRESO(26), fill=MORADO, anchor="ra")
    d.text((W - 40, 72), "No.", font=IMPRESO_N(22), fill=(150, 40, 40), anchor="ra")
    d.text((W - 40, 98), n["folio"], font=FOLIO(40), fill=(190, 30, 30), anchor="ra")
    # campos
    y = 200
    for etiqueta, x0, x1 in [("Sucursal", 40, 520), ("Fecha", 560, 860)]:
        d.text((x0, y), etiqueta + ":", font=IMPRESO_N(22), fill=(90, 80, 110), anchor="ls")
        d.line([x0 + IMPRESO_N(22).getlength(etiqueta + ":") + 8, y + 4, x1, y + 4], fill=(170, 160, 190), width=2)
    y2 = 255
    d.text((40, y2), "Cliente:", font=IMPRESO_N(22), fill=(90, 80, 110), anchor="ls")
    d.line([130, y2 + 4, 860, y2 + 4], fill=(170, 160, 190), width=2)
    # tabla
    top, fila, filas = 290, 64, 9
    cols = [40, 130, 600, 730, 860]
    d.rectangle([cols[0], top, cols[-1], top + 44], fill=(236, 228, 246, 255))
    for t, x0, x1 in zip(["Cant.", "Descripción", "P. unit.", "Importe"], cols, cols[1:]):
        d.text(((x0 + x1) / 2, top + 30), t, font=IMPRESO(20), fill=MORADO, anchor="ms")
    d.rectangle([cols[0], top, cols[-1], top + 44 + fila * filas], outline=(160, 140, 190), width=2)
    for i in range(filas + 1): d.line([cols[0], top + 44 + i * fila, cols[-1], top + 44 + i * fila], fill=(200, 190, 215), width=1)
    for x in cols[1:-1]: d.line([x, top, x, top + 44 + fila * filas], fill=(180, 165, 205), width=2)
    pie = top + 44 + fila * filas
    d.text((600, pie + 50), "TOTAL $", font=IMPRESO(26), fill=MORADO, anchor="ls")
    d.line([720, pie + 54, 860, pie + 54], fill=(170, 160, 190), width=2)
    d.text((40, pie + 110), "Pago:", font=IMPRESO_N(22), fill=(90, 80, 110), anchor="ls")
    # talonario nuevo (casos de Caja): cuarta casilla «Monedero»
    cajas = {"efectivo": 110, "tarjeta": 300, "transferencia": 470, "monedero": 690} if n.get("casilla_monedero") else {"efectivo": 120, "tarjeta": 360, "transferencia": 580}
    for k, x in cajas.items():
        d.rectangle([x, pie + 88, x + 24, pie + 112], outline=(120, 100, 150), width=2)
        d.text((x + 34, pie + 110), {"efectivo": "Efectivo", "tarjeta": "Tarjeta", "transferencia": "Transferencia", "monedero": "Monedero"}[k], font=IMPRESO_N(22), fill=(90, 80, 110), anchor="ls")
    d.text((40, pie + 175), "Atendió:", font=IMPRESO_N(22), fill=(90, 80, 110), anchor="ls")
    d.line([135, pie + 179, 420, pie + 179], fill=(170, 160, 190), width=2)
    d.text((W / 2, H - 30), "Gracias por su preferencia · Conserve su nota", font=IMPRESO_N(18), fill=(150, 140, 170), anchor="ms")

    # lo escrito a mano
    f = rnd.choice(MANOS); tinta = rnd.choice(TINTAS); g = lambda t: f(t)
    dia = int(n["fecha"][8:10]); mes = MESES[int(n["fecha"][5:7]) - 1]
    mano(papel, (175, y), n["sucursal"], g(34), tinta, rnd)
    fecha_txt = rnd.choice([f"{dia}/{mes}/26", f"{dia}-{int(n['fecha'][5:7])}-26", f"{dia:02d}/12/2026"])
    mano(papel, (650, y), fecha_txt, g(34), tinta, rnd)
    if n.get("cliente"): mano(papel, (150, y2), n["cliente"], g(32), tinta, rnd)
    for i, r in enumerate(n["renglones"]):
        yb = top + 44 + fila * (i + 1) - 18
        mano(papel, (72, yb), num(r["cantidad"]), g(32), tinta, rnd)
        desc = r["descripcion"]; tam = 30 if f(30).getlength(desc) < 450 else max(20, int(30 * 450 / f(30).getlength(desc)))
        mano(papel, (140, yb), desc, g(tam), tinta, rnd, giro=1.0)
        if r.get("ilegible"):  # una mancha y un tachón encima de la descripción
            capa = Image.new("RGBA", papel.size, (0, 0, 0, 0)); dd = ImageDraw.Draw(capa)
            for _ in range(7):
                cx, cy = rnd.uniform(160, 560), yb - rnd.uniform(4, 22)
                dd.ellipse([cx - 60, cy - 22, cx + 60, cy + 18], fill=(70, 80, 140, rnd.randint(110, 170)))
            capa = capa.filter(ImageFilter.GaussianBlur(9)); papel.alpha_composite(capa)
        mano(papel, (722, yb), num(r["precio"]), g(30), tinta, rnd, ancla="rs")
        mano(papel, (852, yb), num(r["cantidad"] * r["precio"]), g(30), tinta, rnd, ancla="rs")
    mano(papel, (852, pie + 50), num(n["total_escrito"]), g(38), tinta, rnd, ancla="rs")
    pagos = {k: v for k, v in n["pagos"].items() if v}
    for k, v in pagos.items():
        x = cajas[k]
        mano(papel, (x - 2, pie + 112), "X", g(34), tinta, rnd)
        if len(pagos) > 1: mano(papel, (x + 40, pie + 150), "$" + num(v), g(26), tinta, rnd)
    mano(papel, (150, pie + 175), n.get("vendedora") or "", g(32), tinta, rnd)
    if n.get("anotacion"):  # nota al margen escrita a mano (p. ej. «Devuelve la nota 012603 · a su monedero»)
        mano(papel, (40, pie + 245), n["anotacion"], g(30 if f(30).getlength(n["anotacion"]) < 800 else int(30 * 800 / f(30).getlength(n["anotacion"]))), (170, 40, 40), rnd, giro=1.0)
    if rnd.random() < 0.5:  # firma / rúbrica
        dd = ImageDraw.Draw(papel); pts = [(560 + i * 9, pie + 170 + 12 * math.sin(i * 0.9 + rnd.random())) for i in range(26)]
        dd.line(pts, fill=tinta + (230,), width=3)
    # dobleces y textura del papel
    capa = Image.new("RGBA", papel.size, (0, 0, 0, 0)); dd = ImageDraw.Draw(capa)
    yd = rnd.randint(500, 800); dd.line([0, yd, W, yd + rnd.randint(-15, 15)], fill=(0, 0, 0, 22), width=3)
    papel.alpha_composite(capa.filter(ImageFilter.GaussianBlur(2)))
    return papel

def foto(n, rnd):
    papel = nota_papel(n, rnd)
    W, H = 1000, 1340
    fondo = Image.new("RGB", (W, H), rnd.choice([(118, 92, 70), (96, 96, 100), (150, 125, 95), (70, 75, 85)]))
    # vetas de la mesa
    d = ImageDraw.Draw(fondo)
    for i in range(0, H, 6):
        c = fondo.getpixel((0, 0)); s = int(10 * math.sin(i / 37.0 + rnd.random()))
        d.line([0, i, W, i + rnd.randint(-4, 4)], fill=tuple(max(0, min(255, v + s)) for v in c), width=6)
    fondo = fondo.filter(ImageFilter.GaussianBlur(2)).convert("RGBA")
    ang = rnd.uniform(-5, 5)
    rot = papel.rotate(ang, resample=Image.BICUBIC, expand=True)
    sombra = Image.new("RGBA", rot.size, (0, 0, 0, 0)); sombra.putalpha(rot.getchannel("A").point(lambda a: 110 if a else 0))
    sombra = sombra.filter(ImageFilter.GaussianBlur(14))
    x, y = (W - rot.width) // 2 + rnd.randint(-25, 25), (H - rot.height) // 2 + rnd.randint(-20, 20)
    fondo.alpha_composite(sombra, (x + 14, y + 18)); fondo.alpha_composite(rot, (x, y))
    # luz desigual (viñeta) y un poco de desenfoque de cámara
    luz = Image.radial_gradient("L").resize((W, H)).point(lambda v: int(v * 0.45))
    oscuro = Image.new("RGBA", (W, H), (0, 0, 0, 255)); oscuro.putalpha(luz)
    fondo.alpha_composite(oscuro)
    return fondo.convert("RGB").filter(ImageFilter.GaussianBlur(rnd.uniform(0.3, 0.8)))

def lectura(n):
    """Lo que dice la nota (lo que leería una persona): va incrustado en el PNG como texto «pf-nota»."""
    return {"v": 1, "sucursal": n["sucursal"], "fecha": n["fecha"], "folio": n["folio"], "cliente": n.get("cliente"), "vendedora": n.get("vendedora"),
            "renglones": [{"cantidad": r["cantidad"], "descripcion": None if r.get("ilegible") else r["descripcion"], "precio": r["precio"],
                           "importe": round(r["cantidad"] * r["precio"], 2), "legible": not r.get("ilegible")} for r in n["renglones"]],
            "total": n["total_escrito"], "pagos": n["pagos"], **({"tipo": n["tipo"]} if n.get("tipo") else {})}

def main():
    carpeta = sys.argv[1]; lim = int(sys.argv[sys.argv.index("--limite") + 1]) if "--limite" in sys.argv else None
    notas = json.load(open(os.path.join(carpeta, "notas.json"), encoding="utf-8"))
    hechas = 0
    for i, n in enumerate(notas[:lim] if lim else notas):
        rnd = random.Random(f"{n['sucursal']}-{n['folio']}-{n.get('caso')}")
        sub = os.path.join(carpeta, n.get("carpeta") or n["sucursal"].replace(" ", "_")); os.makedirs(sub, exist_ok=True)
        hhmm = 1000 + (int("0" + "".join(c for c in n["folio"] if c.isdigit())) * 37) % 900
        nombre = n.get("archivo") or f"IMG_{n['fecha'].replace('-', '')}_{hhmm:04d}{i % 60:02d}{'_2' if n.get('caso') == 'foto_repetida' else ''}.png"
        meta = PngInfo(); meta.add_itxt("pf-nota", json.dumps(lectura(n), ensure_ascii=False))
        foto(n, rnd).save(os.path.join(sub, nombre), pnginfo=meta, optimize=True)
        hechas += 1
    print(f"{hechas} fotos en {carpeta}")
    if "--jpg" in sys.argv:  # copia en JPEG por sucursal y folio (para reemplazar fotos ya subidas): <carpeta>/_jpg/<sede_id>_<folio>.jpg
        dj = os.path.join(carpeta, "_jpg"); os.makedirs(dj, exist_ok=True)
        for n in notas:
            if n.get("caso") == "foto_repetida": continue
            im = foto(n, random.Random(f"{n['sucursal']}-{n['folio']}-{n.get('caso')}")); im.thumbnail((1600, 1600))
            im.save(os.path.join(dj, f"{n['sede_id']}_{n['folio']}.jpg"), quality=82)

if __name__ == "__main__":
    main()
