#!/usr/bin/env python3
"""生成 Claude Monitor 应用图标（1024x1024 PNG → iconset → icns）"""
from PIL import Image, ImageDraw, ImageFont
import os, subprocess

SIZE = 1024
OUT_DIR = os.path.dirname(os.path.abspath(__file__))
ICONSET = os.path.join(OUT_DIR, 'icon.iconset')
os.makedirs(ICONSET, exist_ok=True)

# === 绘制 1024x1024 图标 ===
img = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
draw = ImageDraw.Draw(img)

# 圆角矩形背景
margin = 112
rect_size = SIZE - margin * 2
corner_r = 180

# 画渐变背景圆角矩形
for y in range(margin, SIZE - margin):
    t = (y - margin) / rect_size
    r = int(217 + (197 - 217) * t)
    g = int(138 + (106 - 138) * t)
    b = int(107 + (74 - 107) * t)
    draw.line([(margin, y), (SIZE - margin - 1, y)], fill=(r, g, b, 255))

# 应用圆角蒙版
mask = Image.new('L', (SIZE, SIZE), 0)
mdraw = ImageDraw.Draw(mask)
mdraw.rounded_rectangle([margin, margin, SIZE - margin, SIZE - margin], radius=corner_r, fill=255)
bg_layer = img.copy()
img = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
img.paste(bg_layer, mask=mask)
draw = ImageDraw.Draw(img)

# 白色 C 字母
try:
    font = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 580)
except:
    font = ImageFont.truetype('/System/Library/Fonts/SFNSDisplay.ttf', 580)

# 居中绘制
bbox = font.getbbox('C')
w = bbox[2] - bbox[0]
h = bbox[3] - bbox[1]
x = (SIZE - w) / 2 - bbox[0]
y = (SIZE - h) / 2 - bbox[1] - 20
draw.text((x, y), 'C', fill=(255, 255, 255, 255), font=font)

# 右下角绿色对勾徽章
badge_r = 115
badge_cx, badge_cy = 720, 720
# 白色外圈
draw.ellipse([badge_cx - badge_r - 10, badge_cy - badge_r - 10,
              badge_cx + badge_r + 10, badge_cy + badge_r + 10],
             fill=(255, 255, 255, 255))
# 绿色圆
draw.ellipse([badge_cx - badge_r, badge_cy - badge_r,
              badge_cx + badge_r, badge_cy + badge_r],
             fill=(52, 199, 89, 255))
# 白色对勾
check_pts = [(badge_cx - 50, badge_cy + 4), (badge_cx - 14, badge_cy + 42), (badge_cx + 56, badge_cy - 40)]
draw.line(check_pts, fill=(255, 255, 255, 255), width=28, joint='curve')

# 保存 1024 PNG
icon_1024 = os.path.join(OUT_DIR, 'icon-1024.png')
img.save(icon_1024, 'PNG')
print(f'  ✓ {icon_1024}')

# === 生成 iconset 各尺寸 ===
icon_sizes = [
    (16, 'icon_16x16.png'),
    (32, 'icon_16x16@2x.png'),
    (32, 'icon_32x32.png'),
    (64, 'icon_32x32@2x.png'),
    (128, 'icon_128x128.png'),
    (256, 'icon_128x128@2x.png'),
    (256, 'icon_256x256.png'),
    (512, 'icon_256x256@2x.png'),
    (512, 'icon_512x512.png'),
    (1024, 'icon_512x512@2x.png'),
]

for px, name in icon_sizes:
    resized = img.resize((px, px), Image.LANCZOS)
    resized.save(os.path.join(ICONSET, name), 'PNG')
    print(f'  ✓ {name} ({px}px)')

# === iconutil 生成 icns ===
icns_path = os.path.join(OUT_DIR, 'icon.icns')
subprocess.run(['iconutil', '-c', 'icns', ICONSET, '-o', icns_path], check=True)
print(f'\n🎉 图标生成完毕: {icns_path}')
