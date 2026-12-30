#!/usr/bin/env bash
# Fabrique les fichiers d'installation Android (APK) de chaque application MS DIGITAL NETWORK.
# Besoin : JDK 17, Android SDK (build-tools 34, platform android-34), python3 + Pillow.
#   ANDROID_SDK=/chemin/sdk KEYSTORE=/chemin/msdn.keystore KEYSTORE_PASS=... bash build-apks.sh [dossier_sortie]
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_SDK:?Indiquez ANDROID_SDK}"; BT="$SDK/build-tools/34.0.0"; JAR="$SDK/platforms/android-34/android.jar"
KS="${KEYSTORE:?Indiquez KEYSTORE}"; KSP="${KEYSTORE_PASS:?Indiquez KEYSTORE_PASS}"
OUT="${1:-out}"; VNAME="${VERSION_NAME:-1.0.0}"; VCODE="${VERSION_CODE:-1}"
mkdir -p "$OUT"
python3 - "$OUT" "$VNAME" "$VCODE" <<'PY'
import json, os, sys, shutil
from PIL import Image, ImageDraw, ImageFont
out, vname, vcode = sys.argv[1:4]
for app in json.load(open("apps.json")):
    w = os.path.join("build", app["id"]); shutil.rmtree(w, ignore_errors=True)
    os.makedirs(w + "/res/values")
    icon = Image.open(app["icon"]).convert("RGBA")
    for d, s in {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}.items():
        os.makedirs(f"{w}/res/mipmap-{d}")
        icon.resize((s, s), Image.LANCZOS).save(f"{w}/res/mipmap-{d}/ic_launcher.png")
    esc = lambda t: t.replace("&", "&amp;").replace("'", "\\'")
    open(w + "/res/values/strings.xml", "w").write(f'<?xml version="1.0" encoding="utf-8"?>\n<resources>\n<string name="app_name">{esc(app["name"])}</string>\n<string name="start_url">{esc(app["url"])}</string>\n<string name="brand_color">{app["color"]}</string>\n</resources>\n')
    open(w + "/res/values/styles.xml", "w").write(f'<?xml version="1.0" encoding="utf-8"?>\n<resources>\n<color name="brand">{app["color"]}</color>\n<style name="AppTheme" parent="@android:style/Theme.Material.NoActionBar">\n<item name="android:windowBackground">@color/brand</item>\n<item name="android:statusBarColor">@color/brand</item>\n<item name="android:navigationBarColor">@color/brand</item>\n<item name="android:colorAccent">#FFB703</item>\n</style>\n</resources>\n')
    m = open("AndroidManifest.tpl.xml").read().replace("__PKG__", app["pkg"]).replace("__VCODE__", vcode).replace("__VNAME__", vname)
    open(w + "/AndroidManifest.xml", "w").write(m)
PY
for id in $(python3 -c "import json;print(' '.join(a['id'] for a in json.load(open('apps.json'))))"); do
  W="build/$id"; FILE=$(python3 -c "import json;print([a['file'] for a in json.load(open('apps.json')) if a['id']=='$id'][0])")
  mkdir -p "$W/gen" "$W/obj" "$W/dex"
  "$BT/aapt2" compile --dir "$W/res" -o "$W/res.zip"
  "$BT/aapt2" link -o "$W/base.apk" -I "$JAR" --manifest "$W/AndroidManifest.xml" --java "$W/gen" --custom-package site.msdigitalnetwork.app --auto-add-overlay "$W/res.zip"
  javac -nowarn -source 8 -target 8 -bootclasspath "$JAR" -classpath "$JAR" -d "$W/obj" $(find src "$W/gen" -name '*.java')
  java -cp "$BT/lib/d8.jar" com.android.tools.r8.D8 --release --min-api 23 --lib "$JAR" --output "$W/dex" $(find "$W/obj" -name '*.class')
  (cd "$W/dex" && zip -q -j ../base.apk classes.dex)
  "$BT/zipalign" -f -p 4 "$W/base.apk" "$W/aligned.apk"
  java -jar "$BT/lib/apksigner.jar" sign --ks "$KS" --ks-pass "pass:$KSP" --ks-key-alias msdn --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true --out "$OUT/$FILE-$VNAME.apk" "$W/aligned.apk"
  rm -f "$OUT/$FILE-$VNAME.apk.idsig"
  echo "OK $OUT/$FILE-$VNAME.apk"
done
