#!/usr/bin/env python3
"""Fabrique les vidéos de présentation MSDN (diapositives animées, sans voix) avec leurs
miniatures et leurs sous-titres WebVTT. Besoin : Python 3 + Pillow + ffmpeg.
Usage : python3 tools-build/build-presentation-videos.py   (depuis la racine du paquet)"""
import os, subprocess, shutil, tempfile
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
REG = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
W, H = 1280, 720
NIGHT, DEEP, BLUE, GOLD, WHITE, SOFT = (11, 31, 68), (7, 22, 49), (21, 94, 239), (255, 183, 3), (255, 255, 255), (220, 231, 255)
SLIDE, FADE = 4.0, 0.5
LOGO = os.path.join(ROOT, "security/msdn-project/member/public/logo-transparent-256.webp")

VIDEOS = {
    "msdn-presentation": {
        "out": ["security/msdn-project/member/public/media"],
        "bg": "security/msdn-project/member/public/media/msdn-poster.jpg",
        "brand": "MS DIGITAL NETWORK",
        "slides": [
            ("BIENVENUE", "MS Digital Network", "L’écosystème digital pour apprendre, vendre et développer une activité en ligne."),
            ("UN SEUL COMPTE", "Toutes vos applications", "Espace Membres, MS CHOP, MSDN Academy et Agent Studio avec le même compte."),
            ("MSDN ACADEMY", "Apprenez à votre rythme", "Formations, tutoriels et e-books accessibles depuis votre téléphone."),
            ("MS CHOP", "Ouvrez votre boutique", "Vendez des produits physiques ou numériques dans toute l’Afrique."),
            ("PAIEMENTS", "Mobile money et transferts locaux", "Un abonnement n’est activé qu’après confirmation du paiement."),
            ("RETRAITS", "Des règles claires", "Retrait dès 2 000 FCFA au Niger. Frais de 10 % affichés avant validation."),
            ("REJOIGNEZ-NOUS", "msdigitalnetwork.site", "Créez votre compte et installez l’application sur votre téléphone."),
        ],
    },
    "shop-presentation": {
        "out": ["shop/MS_DIGITAL_SHOP/public/media"],
        "bg": "shop/MS_DIGITAL_SHOP/public/media/shop-poster.jpg",
        "brand": "MS CHOP",
        "slides": [
            ("MS CHOP", "La marketplace de toute l’Afrique", "Achetez et vendez depuis votre téléphone, prix en FCFA."),
            ("VENDEURS", "Votre boutique en quelques minutes", "Publiez vos produits, vos photos et vos prix depuis l’espace vendeur."),
            ("CATALOGUE", "Physique, numérique et e-books", "Les fichiers numériques sont remis après paiement confirmé."),
            ("COMMANDES", "Suivi et QR code", "Chaque commande se suit étape par étape jusqu’à la remise."),
            ("CONFIDENTIALITÉ", "Vos ventes restent privées", "Vos ventes et vos revenus ne sont visibles que par vous."),
            ("RETRAITS VENDEUR", "Dès 1 000 FCFA", "Frais de 10 % : le montant net est affiché avant validation."),
            ("COMMENCER", "msdigitalnetwork.site/shop", "Ouvrez MS CHOP et créez votre boutique."),
        ],
    },
    "studio-presentation": {
        "out": ["shop/MS_DIGITAL_SHOP/agent-studio/public/media"],
        "bg": "shop/MS_DIGITAL_SHOP/agent-studio/public/media/studio-poster.jpg",
        "brand": "MS AGENT STUDIO",
        "slides": [
            ("MS AGENT STUDIO", "Vos agents IA, sous votre contrôle", "Un projet de MS Digital Network."),
            ("AGENTS IA", "Une mission, un agent", "Donnez un rôle et des consignes : l’agent rédige, analyse et répond."),
            ("MS CODE", "Décrivez. Il construit.", "Sites, applications et scripts créés à partir d’une description."),
            ("STUDIO DE CRÉATION", "De l’idée à la vidéo", "Scripts, storyboards, visuels et voix pour vos réseaux."),
            ("AUTOMATISATION", "Fini le travail répétitif", "Programmez vos tâches et reliez vos services."),
            ("VOUS GARDEZ LA MAIN", "Rien sans votre accord", "Plafond de dépense à zéro par défaut. Vos clés restent chiffrées."),
            ("COMMENCER", "Votre premier agent vous attend", "Connectez-vous avec votre compte MS Digital Network."),
        ],
    },
}

def wrap(draw, text, font, width):
    lines, cur = [], ""
    for word in text.split():
        test = (cur + " " + word).strip()
        if draw.textlength(test, font=font) <= width: cur = test
        else:
            if cur: lines.append(cur)
            cur = word
    if cur: lines.append(cur)
    return lines

def slide(cfg, index, total, eyebrow, title, text):
    bg = Image.open(os.path.join(ROOT, cfg["bg"])).convert("RGB").resize((W, H)).filter(ImageFilter.GaussianBlur(10))
    img = Image.blend(bg, Image.new("RGB", (W, H), DEEP), 0.8)
    grad = Image.new("L", (W, H)); gd = ImageDraw.Draw(grad)
    for x in range(W): gd.line([(x, 0), (x, H)], fill=int(150 * x / W))
    img = Image.composite(Image.new("RGB", (W, H), NIGHT), img, grad)
    d = ImageDraw.Draw(img)
    logo = Image.open(LOGO).convert("RGBA").resize((84, 84))
    img.paste(logo, (80, 64), logo)
    d.text((184, 90), cfg["brand"], font=ImageFont.truetype(BOLD, 30), fill=WHITE)
    d.rectangle([80, 250, 152, 256], fill=GOLD)
    d.text((80, 276), eyebrow, font=ImageFont.truetype(BOLD, 26), fill=GOLD)
    size = 68
    while True:
        tf = ImageFont.truetype(BOLD, size); tl = wrap(d, title, tf, W - 160)
        if len(tl) <= 2 or size <= 44: break
        size -= 4
    y = 326
    for line in tl:
        d.text((80, y), line, font=tf, fill=WHITE); y += int(size * 1.18)
    bf = ImageFont.truetype(REG, 32); y += 18
    for line in wrap(d, text, bf, W - 200):
        d.text((80, y), line, font=bf, fill=SOFT); y += 46
    x = 80
    for i in range(total):
        d.rounded_rectangle([x, H - 78, x + (54 if i == index else 20), H - 68], radius=5, fill=GOLD if i == index else (90, 115, 165)); x += (54 if i == index else 20) + 10
    return img

def ts(seconds):
    return "%02d:%02d:%06.3f" % (int(seconds // 3600), int(seconds % 3600 // 60), seconds % 60)

def build(name, cfg):
    tmp = tempfile.mkdtemp(); n = len(cfg["slides"]); files = []
    for i, (e, t, x) in enumerate(cfg["slides"]):
        path = os.path.join(tmp, f"s{i}.png"); slide(cfg, i, n, e, t, x).save(path); files.append(path)
    step = SLIDE - FADE
    cmd = ["ffmpeg", "-v", "error", "-y"]
    for f in files: cmd += ["-loop", "1", "-t", str(SLIDE), "-r", "24", "-i", f]
    chain, last = [], "[0:v]"
    for i in range(1, n):
        out = f"[v{i}]"; chain.append(f"{last}[{i}:v]xfade=transition=fade:duration={FADE}:offset={step * i:.2f}{out}"); last = out
    cmd += ["-filter_complex", ";".join(chain) + f";{last}format=yuv420p[o]", "-map", "[o]", "-c:v", "libx264", "-preset", "slow", "-crf", "30",
            "-movflags", "+faststart", "-an", os.path.join(tmp, name + ".mp4")]
    subprocess.run(cmd, check=True)
    vtt = ["WEBVTT", ""]
    for i, (e, t, x) in enumerate(cfg["slides"]):
        start = step * i + (FADE / 2 if i else 0); end = step * (i + 1) + (FADE / 2 if i < n - 1 else FADE)
        vtt += [str(i + 1), f"{ts(start)} --> {ts(end)} line:88%", f"{t}", f"{x}", ""]
    for rel in cfg["out"]:
        dest = os.path.join(ROOT, rel); os.makedirs(dest, exist_ok=True)
        shutil.copy(os.path.join(tmp, name + ".mp4"), os.path.join(dest, name + ".mp4"))
        Image.open(files[0]).save(os.path.join(dest, name + "-poster.jpg"), quality=82, optimize=True)
        open(os.path.join(dest, name + ".fr.vtt"), "w", encoding="utf8").write("\n".join(vtt))
        print(rel, name, os.path.getsize(os.path.join(dest, name + ".mp4")), "octets")
    shutil.rmtree(tmp)

if __name__ == "__main__":
    for name, cfg in VIDEOS.items(): build(name, cfg)
