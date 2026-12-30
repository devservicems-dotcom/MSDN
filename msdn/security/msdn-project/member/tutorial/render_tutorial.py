from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
FRAMES = ROOT / "frames"
OUT = Path(__file__).resolve().parents[1] / "public" / "utilisateur" / "media" / "tutoriel-taches-30s.mp4"
W, H, FPS = 1080, 1920, 30
DURATION = 30.0
SCENE_DUR = (DURATION + 5 * 0.45) / 6
XFADE = 0.45
BG_TOP = (13, 35, 73)
BG_BOTTOM = (21, 94, 239)
WHITE = (255, 255, 255)
INK = (22, 43, 77)
MUTED = (96, 116, 146)
BLUE = (21, 94, 239)
PALE = (234, 241, 255)
GREEN = (22, 163, 110)
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"

SCENES = [
    {
        "title": "Choisis une tâche",
        "caption": "Ouvre « Tâches », choisis une mission et lis les consignes.",
        "kind": "list",
    },
    {
        "title": "Réalise la mission",
        "caption": "Appuie sur « Aller faire la tâche », puis reviens dans MSDN.",
        "kind": "start",
    },
    {
        "title": "Publie et filme",
        "caption": "Filme l’écran environ 30 s. Garde ton code unique visible.",
        "kind": "record",
    },
    {
        "title": "Montre les détails utiles",
        "caption": "Garde le compteur de vues visible s’il est demandé.",
        "kind": "views",
    },
    {
        "title": "Ajoute tes preuves",
        "caption": "Ajoute la vidéo (200 Mo max) et une capture. TikTok : colle le lien.",
        "kind": "upload",
    },
    {
        "title": "Envoie pour vérification",
        "caption": "Envoie la preuve. Vérification sous 24 h; récompense après validation.",
        "kind": "send",
    },
]


def font(size, bold=False):
    return ImageFont.truetype(BOLD if bold else FONT, size=size)


def rr(draw, box, radius, fill, outline=None, width=1):
    draw.rounded_rectangle(box, radius=radius, fill=fill, outline=outline, width=width)


def wrap(draw, text, fnt, max_width):
    lines, current = [], ""
    for word in text.split():
        candidate = f"{current} {word}".strip()
        if draw.textbbox((0, 0), candidate, font=fnt)[2] <= max_width:
            current = candidate
        else:
            if current:
                lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines


def centered(draw, text, y, fnt, fill, max_width=900, spacing=12):
    lines = wrap(draw, text, fnt, max_width)
    line_h = fnt.size + spacing
    for n, line in enumerate(lines):
        box = draw.textbbox((0, 0), line, font=fnt)
        x = (W - (box[2] - box[0])) / 2
        draw.text((x, y + n * line_h), line, font=fnt, fill=fill)
    return y + len(lines) * line_h


def draw_button(draw, box, text, fill=BLUE):
    rr(draw, box, 24, fill)
    fnt = font(37, True)
    boxtext = draw.textbbox((0, 0), text, font=fnt)
    x = (box[0] + box[2] - (boxtext[2] - boxtext[0])) / 2
    y = (box[1] + box[3] - (boxtext[3] - boxtext[1])) / 2 - 4
    draw.text((x, y), text, font=fnt, fill=WHITE)


def draw_phone(draw):
    # App-like phone frame, deliberately illustrative and not a screenshot.
    rr(draw, (135, 484, 945, 1392), 55, (224, 234, 250))
    rr(draw, (153, 502, 927, 1374), 43, WHITE, outline=(207, 220, 243), width=3)
    rr(draw, (464, 520, 616, 532), 6, (199, 212, 234))
    draw.text((207, 560), "MS DIGITAL NETWORK", font=font(25, True), fill=INK)
    rr(draw, (207, 615, 873, 673), 18, PALE)
    draw.text((233, 628), "TÂCHES", font=font(24, True), fill=BLUE)


def scene_card(index, scene):
    im = Image.new("RGB", (W, H), BG_TOP)
    pix = im.load()
    for y in range(H):
        t = y / (H - 1)
        col = tuple(round(BG_TOP[c] * (1 - t) + BG_BOTTOM[c] * t) for c in range(3))
        for x in range(W):
            pix[x, y] = col
    d = ImageDraw.Draw(im)
    # Soft background accents.
    d.ellipse((760, -175, 1270, 340), fill=(23, 70, 145))
    d.ellipse((-170, 1210, 290, 1660), fill=(18, 76, 178))
    d.text((82, 72), "MS DIGITAL NETWORK", font=font(26, True), fill=(220, 232, 255))
    d.text((82, 116), "GUIDE DES TÂCHES", font=font(19, True), fill=(166, 196, 250))
    rr(d, (82, 168, 998, 181), 7, (80, 119, 187))
    rr(d, (82, 168, 82 + int(916 * (index + 1) / len(SCENES)), 181), 7, WHITE)
    d.text((84, 218), f"ÉTAPE {index + 1} / 6", font=font(22, True), fill=(202, 220, 255))
    centered(d, scene["title"], 270, font(58, True), WHITE, 940, 10)
    draw_phone(d)
    # Mock app content inside the phone.
    kind = scene["kind"]
    if kind == "list":
        d.text((207, 704), "Missions disponibles", font=font(31, True), fill=INK)
        rr(d, (207, 766, 873, 1012), 28, (248, 250, 255), outline=(223, 232, 247), width=2)
        d.ellipse((244, 801, 304, 861), fill=(226, 237, 255))
        d.text((259, 813), "✓", font=font(29, True), fill=BLUE)
        d.text((330, 793), "Mission disponible", font=font(30, True), fill=INK)
        d.text((330, 851), "Lis les consignes", font=font(25), fill=MUTED)
        rr(d, (244, 900, 836, 970), 20, PALE)
        d.text((285, 919), "Ouvrir la tâche  →", font=font(28, True), fill=BLUE)
    elif kind == "start":
        d.text((207, 706), "Instructions", font=font(32, True), fill=INK)
        for j, txt in enumerate(["1. Lis ce qui est demandé", "2. Réalise la publication", "3. Prépare ta preuve"]):
            y = 778 + j * 64
            d.ellipse((220, y + 5, 258, y + 43), fill=PALE)
            d.text((232, y + 9), str(j + 1), font=font(20, True), fill=BLUE)
            d.text((278, y + 6), txt, font=font(23), fill=INK)
        draw_button(d, (207, 1014, 873, 1098), "Aller faire la tâche")
        d.text((295, 1143), "Réalise-la, puis reviens ici.", font=font(24), fill=MUTED)
    elif kind == "record":
        d.text((207, 704), "Publication à l’écran", font=font(31, True), fill=INK)
        rr(d, (207, 770, 873, 1010), 26, (246, 249, 255), outline=(223, 232, 247), width=2)
        rr(d, (240, 805, 840, 914), 19, (231, 239, 255))
        d.text((275, 829), "CONTENU PUBLIÉ", font=font(26, True), fill=INK)
        rr(d, (275, 876, 792, 902), 11, (205, 221, 251))
        d.text((275, 930), "CODE UNIQUE VISIBLE", font=font(23, True), fill=BLUE)
        d.ellipse((272, 1032, 316, 1076), fill=(226, 57, 70))
        d.text((337, 1033), "ENREGISTREMENT D’ÉCRAN", font=font(23, True), fill=INK)
        rr(d, (275, 1102, 805, 1174), 20, PALE)
        d.text((408, 1119), "≈ 00:30", font=font(31, True), fill=BLUE)
    elif kind == "views":
        d.text((207, 704), "Pendant l’enregistrement", font=font(30, True), fill=INK)
        rr(d, (207, 770, 873, 1056), 26, (247, 249, 254), outline=(223, 232, 247), width=2)
        d.text((256, 808), "CODE UNIQUE", font=font(23, True), fill=BLUE)
        rr(d, (246, 867, 832, 928), 18, (230, 240, 255))
        d.text((284, 880), "Code visible à l’écran  ✓", font=font(25, True), fill=INK)
        rr(d, (246, 948, 832, 1010), 18, (237, 249, 244))
        d.text((284, 961), "Vues visibles si demandées  ✓", font=font(23, True), fill=GREEN)
        d.text((262, 1092), "Garde l’écran stable et lisible.", font=font(24), fill=MUTED)
    elif kind == "upload":
        d.text((207, 704), "Preuves à joindre", font=font(31, True), fill=INK)
        rows = [("Vidéo d’écran", "30 s conseillées · 200 Mo max"), ("Capture photo", "Obligatoire"), ("Lien TikTok", "Si la tâche est TikTok")]
        for j, (title, sub) in enumerate(rows):
            y = 778 + j * 116
            rr(d, (207, y, 873, y + 96), 22, (249, 251, 255), outline=(223, 232, 247), width=2)
            d.ellipse((235, y + 23, 287, y + 75), fill=PALE if j != 1 else (231, 247, 239))
            d.text((250, y + 31), "✓", font=font(27, True), fill=BLUE if j != 1 else GREEN)
            d.text((310, y + 16), title, font=font(25, True), fill=INK)
            d.text((310, y + 52), sub, font=font(19), fill=MUTED)
    elif kind == "send":
        d.text((207, 704), "Tout est prêt", font=font(32, True), fill=INK)
        for j, txt in enumerate(["Vidéo de preuve", "Capture photo", "Lien ajouté si TikTok"]):
            y = 784 + j * 63
            d.text((253, y), "✓", font=font(28, True), fill=GREEN)
            d.text((302, y + 2), txt, font=font(23), fill=INK)
        draw_button(d, (207, 1000, 873, 1088), "Envoyer la preuve")
        rr(d, (252, 1130, 828, 1200), 19, (237, 249, 244))
        d.text((318, 1148), "En attente de vérification", font=font(23, True), fill=GREEN)
        d.text((286, 1240), "Jusqu’à 24 h · gain après validation", font=font(20), fill=MUTED)

    # Burned-in short captions, safely above bottom controls.
    rr(d, (62, 1450, 1018, 1745), 34, (7, 23, 50))
    cap = wrap(d, scene["caption"], font(38, True), 830)
    line_h = 54
    y0 = 1512 + max(0, (3 - len(cap)) * 13)
    for j, line in enumerate(cap[:4]):
        bb = d.textbbox((0, 0), line, font=font(38, True))
        d.text(((W - (bb[2] - bb[0])) / 2, y0 + j * line_h), line, font=font(38, True), fill=WHITE)
    d.text((82, 1817), "MSDN · TÂCHES", font=font(18, True), fill=(217, 230, 255))
    return im


def make_frames():
    FRAMES.mkdir(parents=True, exist_ok=True)
    for idx, scene in enumerate(SCENES, 1):
        scene_card(idx - 1, scene).save(FRAMES / f"scene_{idx:02d}.png", optimize=True)


def render():
    audio = ROOT / "narration.wav"
    if not audio.exists():
        raise SystemExit(f"Narration manquante : {audio}")
    make_frames()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    inputs = []
    for i in range(1, 7):
        inputs += ["-loop", "1", "-framerate", str(FPS), "-t", f"{SCENE_DUR:.6f}", "-i", str(FRAMES / f"scene_{i:02d}.png")]
    inputs += ["-i", str(audio)]
    filters = []
    for i in range(6):
        filters.append(f"[{i}:v]fps={FPS},format=yuv420p,setsar=1,setpts=PTS-STARTPTS[v{i}]")
    prev = "v0"
    for i in range(1, 6):
        out = f"x{i}"
        offset = i * (SCENE_DUR - XFADE)
        filters.append(f"[{prev}][v{i}]xfade=transition=fade:duration={XFADE}:offset={offset:.6f}[{out}]")
        prev = out
    filters.append(f"[{prev}]trim=duration={DURATION},setpts=PTS-STARTPTS[vout]")
    filters.append(f"[6:a]aresample=48000,apad=pad_dur={DURATION},atrim=duration={DURATION},asetpts=PTS-STARTPTS[aout]")
    cmd = ["ffmpeg", "-y", *inputs, "-filter_complex", ";".join(filters), "-map", "[vout]", "-map", "[aout]", "-t", str(DURATION), "-r", str(FPS), "-c:v", "libx264", "-preset", "medium", "-crf", "23", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", str(OUT)]
    subprocess.run(cmd, check=True)
    print(OUT)


if __name__ == "__main__":
    if "--frames" in sys.argv:
        make_frames()
        print(FRAMES)
    else:
        render()
