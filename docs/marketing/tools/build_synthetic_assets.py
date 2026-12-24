"""Build the synthetic Provider Usage marketing assets with Pillow.

Usage:
    python docs/marketing/tools/build_synthetic_assets.py [path/to/docs/assets]

Requires Python 3.10+, Pillow, numpy and the Segoe UI / Consolas fonts available
on Windows. The real DSH capture (real-panel-ru-anonymized.png) is anonymized
separately and is not produced by this script. All names and figures in these
illustrations are fictional; every feature image carries a synthetic-preview
badge on purpose.
"""
from __future__ import annotations
import os, sys, math, random
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2] / 'assets'
ROOT.mkdir(parents=True, exist_ok=True)
(ROOT / 'screenshots').mkdir(parents=True, exist_ok=True)

U = 2  # supersampling factor for all canvases
FONT_DIR = Path('C:/Windows/Fonts')
FONT_FILES = {
    'regular': FONT_DIR / 'segoeui.ttf',
    'semibold': FONT_DIR / 'seguisb.ttf',
    'bold': FONT_DIR / 'segoeuib.ttf',
    'mono': FONT_DIR / 'consola.ttf',
    'monob': FONT_DIR / 'consolab.ttf',
}
_font_cache = {}
def font(size: float, weight: str = 'regular') -> ImageFont.FreeTypeFont:
    key = (weight, round(size * U, 2))
    if key not in _font_cache:
        _font_cache[key] = ImageFont.truetype(str(FONT_FILES[weight]), int(round(size * U)))
    return _font_cache[key]

class Painter:
    def __init__(self, img: Image.Image, scale: float = U):
        self.img = img
        self.d = ImageDraw.Draw(img)
        self.s = scale
    def px(self, v): return int(round(v * self.s))
    def rr(self, x, y, w, h, r, fill=None, outline=None, width=1):
        self.d.rounded_rectangle((self.px(x), self.px(y), self.px(x+w), self.px(y+h)), radius=self.px(r), fill=fill, outline=outline, width=max(1, self.px(width)))
    def ellipse(self, x, y, w, h, fill=None, outline=None, width=1):
        self.d.ellipse((self.px(x), self.px(y), self.px(x+w), self.px(y+h)), fill=fill, outline=outline, width=max(1, self.px(width)))
    def line(self, x1, y1, x2, y2, fill, width=1):
        self.d.line((self.px(x1), self.px(y1), self.px(x2), self.px(y2)), fill=fill, width=max(1, self.px(width)))
    def arc(self, x, y, w, h, start, end, fill, width=1):
        self.d.arc((self.px(x), self.px(y), self.px(x+w), self.px(y+h)), start=start, end=end, fill=fill, width=max(1, self.px(width)))
    def tw(self, text, size, weight='regular'):
        return self.d.textlength(text, font=font(size, weight)) / self.s
    def text(self, x, y, text, size, weight='regular', fill=(245,247,251), anchor='la'):
        self.d.text((self.px(x), self.px(y)), text, font=font(size, weight), fill=fill, anchor=anchor)
    def text_mid(self, x, cy, text, size, weight='regular', fill=(245,247,251), anchor='lm'):
        self.d.text((self.px(x), self.px(cy)), text, font=font(size, weight), fill=fill, anchor=anchor)
    def rich(self, x, y, segments, size, anchor='la'):
        cx = x
        for s in segments:
            text = s[0]
            weight = s[1] if len(s) > 1 else 'regular'
            fill = s[2] if len(s) > 2 else TEXT
            self.text(cx, y, text, size, weight, fill, anchor='la')
            cx += self.tw(text, size, weight)
        return cx
    def wrap(self, text, size, weight, max_w):
        words = text.split()
        lines, cur = [], ''
        for w in words:
            cand = (cur + ' ' + w).strip()
            if self.tw(cand, size, weight) <= max_w or not cur:
                cur = cand
            else:
                lines.append(cur); cur = w
        if cur: lines.append(cur)
        return lines

# Palette: DSH-neutral UI cards on a deep navy/teal brand stage.
BG_TOP = (6, 10, 19)
BG_BOT = (12, 20, 36)
PANEL_BG = (34, 34, 39)
CARD_BG = (33, 33, 36)
INNER_BG = (53, 54, 59)
CARD_BORDER = (56, 56, 64)
PANEL_BORDER = (83, 85, 98)
ACTIVE_BORDER = (239, 242, 248)
TEXT = (246, 247, 251)
MUTED = (185, 188, 198)
DIM = (143, 147, 161)
TRACK = (64, 65, 74)
FILL = (248, 249, 251)
BLUE = (96, 165, 250)
CYAN = (94, 234, 212)
TEAL = (45, 212, 191)
GREEN = (74, 222, 128)
AMBER = (245, 158, 11)
AMBER_TEXT = (251, 191, 36)
RED = (248, 113, 113)
CHIP_BG = (44, 45, 53)
CHIP_BORDER = (76, 77, 90)

# ---------- generic background helpers ----------

def gradient_rgb(w, h, top, bot, glow=None):
    import numpy as np
    y = np.linspace(0.0, 1.0, h)[:, None, None]
    x = np.linspace(0.0, 1.0, w)[None, :, None]
    base = np.array(top, dtype=np.float32) * (1 - y) + np.array(bot, dtype=np.float32) * y
    # subtle horizontal lift
    base = base + (x - 0.5) * np.array([4.0, 7.0, 13.0], dtype=np.float32)
    arr = np.clip(base, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, 'RGB').convert('RGBA')

def add_glow(base: Image.Image, cx, cy, rx, ry, color, alpha=90, blur=120):
    w, h = base.size
    layer = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.ellipse((int((cx-rx)*U), int((cy-ry)*U), int((cx+rx)*U), int((cy+ry)*U)), fill=(*color, alpha))
    layer = layer.filter(ImageFilter.GaussianBlur(blur * U / 2))
    base.alpha_composite(layer)

def add_dot_grid(base: Image.Image, x0, y0, x1, y1, step=28, radius=1.1, color=(148, 163, 184), alpha=36):
    layer = Image.new('RGBA', base.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    yy = y0
    while yy < y1:
        xx = x0
        while xx < x1:
            cx, cy = int(xx * U), int(yy * U)
            r = radius * U
            d.ellipse((cx-r, cy-r, cx+r, cy+r), fill=(*color, alpha))
            xx += step
        yy += step
    base.alpha_composite(layer)

def add_arcs(base: Image.Image, x, y, sizes, colors, width=2, alpha=70, start=-70, end=150):
    layer = Image.new('RGBA', base.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for i, size in enumerate(sizes):
        c = colors[i % len(colors)]
        box = (int((x - size/2) * U), int((y - size/2) * U), int((x + size/2) * U), int((y + size/2) * U))
        d.arc(box, start=start, end=end + i * 42, fill=(*c, alpha), width=int(width * U))
    layer = layer.filter(ImageFilter.GaussianBlur(0.5 * U))
    base.alpha_composite(layer)

def drop_shadow(base: Image.Image, x, y, w, h, r=22, alpha=150, blur=28, dy=18):
    layer = Image.new('RGBA', base.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle((int((x-2)*U), int((y+dy)*U), int((x+w+2)*U), int((y+h+dy)*U)), radius=int(r*U), fill=(0, 0, 0, alpha))
    layer = layer.filter(ImageFilter.GaussianBlur(blur * U / 2))
    base.alpha_composite(layer)

def paste_rgba(base: Image.Image, layer: Image.Image, x, y, width=None, height=None):
    if width is not None:
        nh = int(round(layer.height * width / layer.width)) if height is None else int(round(height * U))
        layer = layer.resize((int(round(width * U)), nh), Image.Resampling.LANCZOS)
    base.alpha_composite(layer, (int(round(x * U)), int(round(y * U))))

def save_png(img: Image.Image, path: Path, optimize=True):
    if img.mode == 'RGBA':
        # flatten transparent images only when needed; screenshots are opaque
        bg = Image.new('RGB', img.size, (0, 0, 0))
        bg.paste(img, mask=img.split()[-1])
        img = bg
    img.resize((img.width // U, img.height // U), Image.Resampling.LANCZOS).save(path, 'PNG', optimize=optimize)

# ---------- localized strings (mirroring the plugin's UI locale files) ----------

STR = {
 'en': {
  'title': 'Provider usage', 'refresh': 'Refresh', 'close': '×', 'updated': 'Updated 08:16',
  'm5': '5-hour', 'week': 'Weekly', 'month': 'Monthly',
  'reset0': 'resets in 4h 58m', 'reset36': 'resets in 3d 18h', 'reset18': 'resets in 30d 12h',
  'reset_3d4': 'resets in 3d 4h', 'reset_2d16': 'resets in 2d 16h', 'reset_4d8': 'resets in 4d 8h',
  'reset_7d18': 'resets in 7d 18h', 'reset_5d9': 'resets in 5d 9h',
  'active': 'Active', 'plan_go': 'GO', 'plan_pro': 'PRO', 'plan_google': 'GOOGLE AI PRO',
  'high': 'High usage', 'limit': 'Limit reached', 'stale': 'Stale', 'credits': 'Credits',
  'balance': 'Balance', 'cr': 'cr.', 'go_team': 'OpenCode Go · Team', 'go_studio': 'OpenCode Go · Studio',
  'codex': 'OpenAI Codex', 'antigravity': 'Antigravity Gemini', 'openai_api': 'OpenAI API', 'routerai': 'RouterAI RU',
  'nano': 'NanoGPT',
  'gem_week': 'Gemini models · Weekly', 'cg_week': 'Claude and GPT models · Weekly',
  'monthly_limit': 'Monthly limit', 'spend_month': 'Monthly spend:', 'limit_month': 'Monthly limit:',
  'left_limit': 'Left to limit:', 'warn_spend': 'Spend limit is not enforced · credit balance only in OpenAI Platform → Billing',
  'monthly_spend_label': 'Monthly spend:', 'monthly_limit_label': 'Monthly limit:', 'no_limit': 'no limit',
  'server': 'Server', 'model': 'Loaded model:', 'ram': 'RAM', 'loadavg': 'Load average',
  'gpu0': 'GPU 0 · NVIDIA RTX 4090', 'gpu1': 'GPU 1 · NVIDIA RTX 4090', 'vram': 'VRAM', 'load': 'Load', 'temp': 'Temp', 'power': 'Power',
  'stale_line': 'Showing last successful data: The provider did not respond in time.',
  'week_compact': 'Weekly: 100% · resets in 3d 4h',
  'langbadge': 'EN', 'synthetic': 'SYNTHETIC PREVIEW',
 },
 'ru': {
  'title': 'Лимиты провайдеров', 'refresh': 'Обновить', 'close': '×', 'updated': 'Обновлено 08:16',
  'm5': '5 часов', 'week': 'Неделя', 'month': 'Месяц',
  'reset0': 'сброс через 4ч 58м', 'reset36': 'сброс через 3д 18ч', 'reset18': 'сброс через 30д 12ч',
  'reset_3d4': 'сброс через 3д 4ч', 'reset_2d16': 'сброс через 2д 16ч', 'reset_4d8': 'сброс через 4д 8ч',
  'reset_7d18': 'сброс через 7д 18ч', 'reset_5d9': 'сброс через 5д 9ч',
  'active': 'Активен', 'plan_go': 'GO', 'plan_pro': 'PRO', 'plan_google': 'GOOGLE AI PRO',
  'high': 'Высокий расход', 'limit': 'Лимит исчерпан', 'stale': 'Устарело', 'credits': 'Кредиты',
  'balance': 'Баланс', 'cr': 'кр.', 'go_team': 'OpenCode Go · Team', 'go_studio': 'OpenCode Go · Studio',
  'codex': 'OpenAI Codex', 'antigravity': 'Antigravity Gemini', 'openai_api': 'OpenAI API', 'routerai': 'RouterAI RU',
  'nano': 'NanoGPT',
  'gem_week': 'Модели Gemini · Неделя', 'cg_week': 'Модели Claude и GPT · Неделя',
  'monthly_limit': 'Месячный лимит', 'spend_month': 'Расход за месяц:', 'limit_month': 'Лимит за месяц:',
  'left_limit': 'До лимита расходов:', 'warn_spend': 'Лимит расходов не применяется · баланс кредитов — только в OpenAI Platform → Billing',
  'monthly_spend_label': 'Расход за месяц:', 'monthly_limit_label': 'Лимит за месяц:', 'no_limit': 'без лимита',
  'server': 'Сервер', 'model': 'Загруженная модель:', 'ram': 'RAM', 'loadavg': 'Средняя нагрузка',
  'gpu0': 'GPU 0 · NVIDIA RTX 4090', 'gpu1': 'GPU 1 · NVIDIA RTX 4090', 'vram': 'Видеопамять', 'load': 'Нагрузка', 'temp': 'Темп.', 'power': 'Питание',
  'stale_line': 'Показаны последние успешные данные: Провайдер не ответил вовремя.',
  'week_compact': 'Неделя: 100% · сброс через 3д 4ч',
  'langbadge': 'RU', 'synthetic': 'СИНТЕТИЧЕСКАЯ ИЛЛЮСТРАЦИЯ',
 },
}

# ---------- popover renderer (drawn at 2x; design width 480) ----------
PW = 480
T = 2

def gauge_icon(p: Painter, x, y, size=18, color=TEXT, w=1.8):
    cx, cy = x + size/2, y + size/2
    r = size * 0.36
    p.arc(cx-r, cy-r, r*2, r*2, 205, 335, color, w)
    p.line(cx, cy+size*0.10, cx+size*0.21, cy-size*0.16, color, w)
    rr = size * 0.055
    p.ellipse(cx-rr, cy+size*0.10-rr, rr*2, rr*2, fill=color)

def chip(p: Painter, x, y, text, *, tone='plan', size=12.5, h=22):
    # returns width
    tw = p.tw(text, size, 'semibold')
    w = tw + 15
    fills = {'plan': CHIP_BG, 'active': (35, 48, 72), 'warn': (55, 43, 24), 'err': (58, 35, 39), 'ok': (28, 52, 44), 'neutral': (46, 47, 55)}
    borders = {'plan': (86, 88, 102), 'active': (77, 124, 204), 'warn': (128, 92, 34), 'err': (135, 74, 80), 'ok': (43, 119, 98), 'neutral': (89, 91, 105)}
    colors = {'plan': MUTED, 'active': BLUE, 'warn': AMBER_TEXT, 'err': RED, 'ok': GREEN, 'neutral': MUTED}
    p.rr(x, y, w, h, h/2, fill=fills[tone], outline=borders[tone], width=1)
    p.text_mid(x + 7.5, y + h/2 - 0.3, text, size, 'semibold', colors[tone], anchor='lm')
    return w

def balance_pill(p: Painter, x, y, label, value, tone='ok'):
    lw = p.tw(label, 12.5, 'regular')
    vw = p.tw(value, 12.5, 'semibold')
    w = lw + vw + 25
    h = 24
    fill = (31, 49, 53) if tone == 'ok' else (43, 44, 51)
    border = (42, 92, 82) if tone == 'ok' else (74, 76, 87)
    p.rr(x, y, w, h, 7, fill=fill, outline=border, width=1)
    p.text_mid(x + 8, y + h/2 - 0.4, label, 12.5, 'regular', MUTED, anchor='lm')
    p.text_mid(x + 8 + lw + 5, y + h/2 - 0.4, value, 12.5, 'semibold', GREEN if tone == 'ok' else TEXT, anchor='lm')
    return w, h

class Panel:
    def __init__(self, lang):
        self.lang = lang
        self.s = STR[lang]
        self.W = PW
        self.HMAX = 1500
        self.img = Image.new('RGBA', (PW * T, self.HMAX * T), (*PANEL_BG, 255))
        self.p = Painter(self.img, T)
        self.y = 14

    def header(self):
        p, s = self.p, self.s
        gauge_icon(p, 17, 15, 19, TEXT, 1.8)
        p.text(42, 14, s['title'], 18, 'semibold', TEXT)
        # buttons
        bw = p.tw(s['refresh'], 13.5, 'regular') + 26
        bh = 29
        by = 11
        bx_close = PW - 16 - 32
        p.rr(bx_close, by, 32, bh, 8, fill=(38, 39, 45), outline=(88, 90, 104), width=1)
        p.text_mid(bx_close + 16, by + bh/2 - 0.5, s['close'], 20, 'regular', MUTED, anchor='mm')
        bx = bx_close - 9 - bw
        p.rr(bx, by, bw, bh, 8, fill=(38, 39, 45), outline=(88, 90, 104), width=1)
        p.text_mid(bx + bw/2, by + bh/2 - 0.4, s['refresh'], 13.5, 'regular', TEXT, anchor='mm')
        self.y = 51
        p.line(16, self.y, PW - 16, self.y, (62, 63, 73), 1)
        self.y += 11

    def card_start(self, x=16, y=None, pad_x=13, pad_y=11):
        self._cx = x + pad_x
        self._cright = PW - 16 - pad_x
        self._cw = PW - 32
        return y if y is not None else self.y

    def head(self, name, chips, title_size=16.4, y=None):
        p, s = self.p, self.s
        cy = self.y if y is None else y
        # chips right aligned
        cws = []
        for text, tone in reversed(chips):
            tw = p.tw(text, 12.5, 'semibold') + 15
            cws.append((text, tone, tw))
        total = sum(w for _,_,w in cws) + 5 * (len(cws)-1)
        cx = self._cright - total
        for text, tone, w in reversed(cws):
            chip(p, cx, cy - 1, text, tone=tone, size=12.5, h=22)
            cx += w + 5
        # title (shrink if necessary)
        max_title_w = self._cright - total - 10 - self._cx
        ts = title_size
        while p.tw(name, ts, 'semibold') > max_title_w and ts > 12:
            ts -= 0.3
        p.text(self._cx, cy + 0.5, name, ts, 'semibold', TEXT)
        return cy + 22

    def meter(self, label, percent, reset, y, tone='normal'):
        p = self.p
        lw = p.tw(label, 14, 'regular')
        rw = p.tw(reset, 13.2, 'regular') if reset else 0
        vw = p.tw(f'{percent}%', 14.2, 'semibold')
        right = self._cright
        if reset:
            p.text(right, y, reset, 13.2, 'regular', MUTED, anchor='ra')
            right -= rw + 7
        p.text(right, y - 0.2, f'{percent}%', 14.2, 'semibold', TEXT, anchor='ra')
        p.text(self._cx, y, label, 14, 'regular', MUTED)
        ty = y + 23
        p.rr(self._cx, ty, self._cright - self._cx, 5, 2.5, fill=TRACK)
        if percent > 0:
            fw = (self._cright - self._cx) * percent / 100.0
            col = FILL if tone == 'normal' else (AMBER if tone == 'warn' else RED)
            p.rr(self._cx, ty, max(5, fw), 5, 2.5, fill=col)
        return ty + 5

    def finish_card(self, top, bottom, active=False, fill=CARD_BG):
        p = self.p
        # card background + border are drawn behind content; easier: draw now with alpha not possible, so draw before content.
        pass

    def close_panel(self):
        p, s = self.p, self.s
        # footer
        self.y += 5
        p.line(16, self.y, PW - 16, self.y, (62, 63, 73), 1)
        self.y += 9
        p.text(16, self.y, s['updated'], 13.2, 'regular', DIM)
        code = '/provider-usage'
        cw = p.tw(code, 12.4, 'mono') + 12
        p.rr(PW - 16 - cw, self.y - 2.5, cw, 22, 5, fill=(42, 43, 50))
        p.text_mid(PW - 16 - cw/2, self.y + 8.3, code, 12.4, 'mono', MUTED, anchor='mm')
        H = int(self.y + 22 + 13)
        img = self.img.crop((0, 0, PW * T, H * T))
        # rounded mask
        mask = Image.new('L', img.size, 0)
        md = ImageDraw.Draw(mask)
        md.rounded_rectangle((0, 0, img.width - 1, img.height - 1), radius=17 * T, fill=255)
        img.putalpha(mask)
        # border
        border_layer = Image.new('RGBA', img.size, (0, 0, 0, 0))
        bd = ImageDraw.Draw(border_layer)
        bd.rounded_rectangle((1, 1, img.width - 2, img.height - 2), radius=17 * T, outline=(*PANEL_BORDER, 255), width=2)
        # keep border inside mask
        bm = Image.new('L', img.size, 0)
        ImageDraw.Draw(bm).rounded_rectangle((0, 0, img.width - 1, img.height - 1), radius=17 * T, fill=255)
        ba = border_layer.getchannel('A')
        from PIL import ImageChops
        border_layer.putalpha(ImageChops.multiply(ba, bm))
        img.alpha_composite(border_layer)
        return img

def draw_boxed_card(p: Panel, draw_fn):
    # draw_fn(top) returns bottom y; card box is drawn first onto a separate overlay composited below content.
    top = p.y
    # We cannot know height before drawing; draw onto a temporarily duplicated layer is overkill.
    # Use simple convention: each card helper computes its own height with a pre-pass layout.
    pass

# Instead of generic framework, each card computes its content directly on a card layer then pastes into panel.
def make_card(lang, draw_content, pad_x=13, pad_y=11, active=False, fill=CARD_BG, border=CARD_BORDER):
    # draw_content(p, inner_width, set_height) draws at local coords starting (pad_x, pad_y)
    maxh = 700
    layer = Image.new('RGBA', (PW * T, maxh * T), (0, 0, 0, 0))
    p = Painter(layer, T)
    bottom = draw_content(p, pad_x, pad_y)
    h = int(math.ceil(bottom + pad_y))
    # background
    bg = Image.new('RGBA', (PW * T, h * T), (0, 0, 0, 0))
    bd = ImageDraw.Draw(bg)
    bd.rounded_rectangle((0, 0, PW * T - 1, h * T - 1), radius=11 * T, fill=(*fill, 255), outline=(*(ACTIVE_BORDER if active else border), 255), width=int((1.7 if active else 1.1) * T))
    # content mask rounded to avoid spills
    bg.alpha_composite(layer.crop((0, 0, PW * T, h * T)))
    return bg, h

def add_card(panel: Panel, card_img, gap=9):
    img, h = card_img
    panel.img.alpha_composite(img, (16 * T, panel.y * T))
    panel.y += int(h) + gap

def content_head(p: Painter, lang, name, chips, inner_w, title_size=16.4, y=11, x=13):
    s = STR[lang]
    right = PW - 16 - x
    cws = []
    for text, tone in reversed(chips):
        tw = p.tw(text, 12.5, 'semibold') + 15
        cws.append((text, tone, tw))
    total = sum(w for _, _, w in cws) + 5 * (len(cws) - 1)
    cx = right - total
    for text, tone, w in reversed(cws):
        chip(p, cx, y - 1, text, tone=tone, size=12.5, h=22)
        cx += w + 5
    max_title_w = right - total - 10 - x
    ts = title_size
    while p.tw(name, ts, 'semibold') > max_title_w and ts > 11:
        ts -= 0.3
    p.text(x, y + 0.5, name, ts, 'semibold', TEXT)
    return y + 22

def content_meter(p: Painter, x, right, y, label, percent, reset, tone='normal'):
    p.text(x, y, label, 14, 'regular', MUTED)
    rx = right
    if reset:
        rw = p.tw(reset, 13.2, 'regular')
        p.text(rx, y, reset, 13.2, 'regular', MUTED, anchor='ra')
        rx -= rw + 7
    p.text(rx, y - 0.2, f'{percent}%', 14.2, 'semibold', TEXT, anchor='ra')
    ty = y + 23
    p.rr(x, ty, right - x, 5, 2.5, fill=TRACK)
    if percent > 0:
        fw = (right - x) * max(0, min(100, percent)) / 100.0
        col = FILL if tone == 'normal' else (AMBER if tone == 'warn' else RED)
        p.rr(x, ty, max(5, fw), 5, 2.5, fill=col)
    return ty + 5

def card_opencode(lang, active=True, percent=(0, 36, 18), resets=None, name_key='go_studio', compact=False, active_chip=True):
    s = STR[lang]
    if resets is None:
        resets = [s['reset0'], s['reset36'], s['reset18']]
    def content(p, x, y):
        head = content_head(p, lang, s[name_key], [(s['active'], 'active')] + ([('GO', 'plan')] if active_chip else []), PW - 32 - 2*x, y=y, x=x) if active else content_head(p, lang, s[name_key], [('GO', 'plan')], PW - 32 - 2*x, y=y, x=x)
        right = PW - 16 - x
        cy = head + 7
        for label, pc, rs in zip([s['m5'], s['week'], s['month']], percent, resets):
            cy = content_meter(p, x, right, cy, label, pc, rs)
            cy += 6
        return cy - 4
    return make_card(lang, content, active=active)

def card_compact(lang, name, chips, line, balance=None, compact_extra_gap=True):
    def content(p, x, y):
        head = content_head(p, lang, name, chips, PW - 32 - 2*x, y=y, x=x)
        cy = head + 2
        p.text(x, cy, line, 13.5, 'regular', RED)
        cy += 19
        if balance:
            label, value = balance
            w, h = balance_pill(p, x, cy + 1, label, value, 'ok')
            cy += h + 1
        return cy
    return make_card(lang, content, pad_y=9)

def card_antigravity(lang, gem=(92, 72), cg=(44, 0), resets=None):
    s = STR[lang]
    if resets is None:
        resets = [(s['reset_5d9'], s['reset_5d9']), (s['reset_5d9'], '')]
    def content(p, x, y):
        head = content_head(p, lang, s['antigravity'], [(s['plan_google'], 'plan'), (s['high'], 'warn')], PW - 32 - 2*x, y=y, x=x)
        right = PW - 16 - x
        cy = head + 7
        cy = content_meter(p, x, right, cy, s['gem_week'], gem[0], resets[0][0], 'warn' if gem[0] >= 90 else 'normal')
        cy += 6
        cy = content_meter(p, x, right, cy, s['cg_week'], cg[0], resets[1][0], 'normal')
        cy += 6
        # second Gemini 5h row? Keep compact; show 5h as tooltip not screenshot.
        return cy - 4
    return make_card(lang, content)

def card_openai_api(lang, percent=82):
    s = STR[lang]
    if lang == 'en':
        spend, limit, left = '$148.20', '$250.00', '$101.80'
    else:
        spend, limit, left = '148,20 $', '250,00 $', '101,80 $'
    def content(p, x, y):
        head = content_head(p, lang, s['openai_api'], [(s['high'], 'warn')], PW - 32 - 2*x, y=y, x=x)
        right = PW - 16 - x
        cy = content_meter(p, x, right, head + 7, s['monthly_limit'], percent, s['reset_7d18'], 'warn')
        cy += 8
        # stats: two spans
        a = s['spend_month'] + ' ' + spend
        b = s['limit_month'] + ' ' + limit
        p.text(x, cy, a, 13.5, 'regular', MUTED)
        p.text(x + p.tw(a, 13.5, 'regular') + 14, cy, b, 13.5, 'regular', MUTED)
        cy += 20
        wl = s['left_limit']
        p.text(x, cy, wl, 13.6, 'semibold', TEXT)
        p.text(x + p.tw(wl, 13.6, 'semibold') + 4, cy, left, 13.8, 'semibold', TEXT)
        cy += 21
        lines = p.wrap(s['warn_spend'], 12.6, 'regular', right - x)
        for ln in lines:
            p.text(x, cy, ln, 12.6, 'regular', AMBER_TEXT)
            cy += 18
        return cy - 1
    return make_card(lang, content, pad_y=12)

def card_routerai(lang):
    s = STR[lang]
    def content(p, x, y):
        head = content_head(p, lang, s['routerai'], [], PW - 32 - 2*x, y=y, x=x)
        cy = head + 7
        balance_pill(p, x, cy, s['balance'], '1,250.00 ₽' if lang == 'en' else '1 250,00 ₽', 'ok')
        cy += 31
        if lang == 'en':
            p.text(x, cy, 'Monthly spend: 412.00 ₽   Monthly limit: no limit', 13.4, 'regular', MUTED)
        else:
            p.text(x, cy, 'Расход за месяц: 412,00 ₽   Лимит за месяц: без лимита', 13.4, 'regular', MUTED)
        return cy + 18
    return make_card(lang, content)

def card_routerai_full(lang):
    s = STR[lang]
    def content(p, x, y):
        head = content_head(p, lang, s['routerai'], [], PW - 32 - 2*x, y=y, x=x)
        cy = head + 7
        balance_pill(p, x, cy, s['balance'], '1,250.00 ₽' if lang == 'en' else '1 250,00 ₽', 'ok')
        cy += 31
        if lang == 'en':
            p.text(x, cy, 'Monthly spend: 412.00 ₽   ·   Monthly limit: no limit', 13.4, 'regular', MUTED)
        else:
            p.text(x, cy, 'Расход за месяц: 412,00 ₽   ·   Лимит за месяц: без лимита', 13.4, 'regular', MUTED)
        return cy + 18
    return make_card(lang, content)

def card_failing_codex(lang):
    s = STR[lang]
    return card_compact(lang, s['codex'], [('PRO', 'plan'), (s['limit'], 'err')], 'Weekly: 100% · resets in 2d 16h' if lang == 'en' else 'Неделя: 100% · сброс через 2д 16ч', (s['credits'], '2,460.00 cr.' if lang == 'en' else '2 460,00 кр.'))

def card_failing_opencode(lang):
    s = STR[lang]
    return card_compact(lang, s['go_team'], [(s['limit'], 'err')], s['week_compact'])

def card_stale_opencode(lang, percent=(36, 18)):
    s = STR[lang]
    def content(p, x, y):
        head = content_head(p, lang, s['go_studio'], [(s['active'], 'active'), (s['stale'], 'warn'), ('GO', 'plan')], PW - 32 - 2*x, y=y, x=x)
        right = PW - 16 - x
        cy = head + 7
        for ln in p.wrap(s['stale_line'], 13.2, 'regular', right - x):
            p.text(x, cy, ln, 13.2, 'regular', AMBER_TEXT)
            cy += 18
        cy += 3
        cy = content_meter(p, x, right, cy, s['week'], percent[0], s['reset36'], 'normal')
        cy += 6
        cy = content_meter(p, x, right, cy, s['month'], percent[1], s['reset18'], 'normal')
        return cy - 4
    return make_card(lang, content)

def card_compact_simple(lang, name, chips, line):
    return card_compact(lang, name, chips, line, None)

def card_server(lang):
    s = STR[lang]
    def content(p, x, y):
        # server header
        p.text(x, y + 1, f"{s['server']} · gpu-worker-01", 14.6, 'semibold', TEXT)
        cy = y + 24
        p.text(x, cy, f"{s['model']} qwen3-coder-30b-a3b-q4", 13.3, 'regular', MUTED)
        cy += 21
        # RAM
        p.text(x, cy, 'RAM', 13.6, 'regular', MUTED)
        val = '11.8 / 184.3 GiB (6%)' if lang == 'en' else '11,8 / 184,3 ГиБ (6%)'
        p.text(PW - 16 - x, cy, val, 13.8, 'semibold', GREEN, anchor='ra')
        cy += 19
        p.rr(x, cy, PW - 16 - 2*x, 4, 2, fill=TRACK)
        p.rr(x, cy, max(5, (PW - 16 - 2*x) * 0.06), 4, 2, fill=GREEN)
        cy += 10
        p.text(x, cy, s['loadavg'], 13.6, 'regular', MUTED)
        p.text(PW - 16 - x, cy, '1.20 / 0.95 / 0.88', 13.8, 'semibold', TEXT, anchor='ra')
        cy += 24
        # GPU boxes
        gpus = [
            (s['gpu0'], 38, '9.1 / 24 GiB (38%)' if lang == 'en' else '9,1 / 24 ГиБ (38%)', '42%', '51°C', '138 / 450 W'),
            (s['gpu1'], 71, '17.0 / 24 GiB (71%)' if lang == 'en' else '17,0 / 24 ГиБ (71%)', '86%', '64°C', '312 / 450 W'),
        ]
        for title, pct, vram, load, temp, power in gpus:
            box_top = cy
            bx, bw = x, PW - 16 - 2*x
            p.rr(bx, box_top, bw, 93, 8, fill=INNER_BG, outline=(72, 73, 82), width=1)
            ix = bx + 11
            ir = bx + bw - 11
            iy = box_top + 10
            p.text(ix, iy, title, 13.8, 'semibold', TEXT)
            right = s['vram'] if False else None
            p.text(ir, iy, f'{pct}%', 13.8, 'semibold', GREEN, anchor='ra')
            cy2 = iy + 23
            p.rr(ix, cy2, ir - ix, 4, 2, fill=(62, 64, 72))
            p.rr(ix, cy2, (ir - ix) * pct / 100.0, 4, 2, fill=GREEN)
            cy2 += 11
            p.text(ix, cy2, f"{s['vram']}: {vram}", 12.7, 'regular', MUTED)
            # second col right half
            col2 = ix + (ir - ix) * 0.60
            p.text(col2, cy2, f"{s['load']}: {load}", 12.7, 'regular', MUTED)
            p.text(col2 + (ir - ix) * 0.23, cy2, f"{s['temp']}: {temp}", 12.7, 'regular', MUTED)
            cy2 += 17
            p.text(ix, cy2, f"{s['power']}: {power}", 12.7, 'regular', MUTED)
            cy = box_top + 93 + 6
        return cy + 0
    return make_card(lang, content, pad_y=12)

def render_popover(lang: str, variant: str):
    s = STR[lang]
    panel = Panel(lang)
    panel.header()
    if variant == 'hero':
        add_card(panel, card_opencode(lang))
        add_card(panel, card_failing_codex(lang))
        add_card(panel, card_antigravity(lang))
        add_card(panel, card_openai_api(lang))
    elif variant == 'exhausted':
        add_card(panel, card_failing_opencode(lang))
        add_card(panel, card_failing_codex(lang))
        # third compact: Antigravity exhausted
        add_card(panel, card_compact(lang, s['antigravity'], [(s['plan_google'], 'plan'), (s['limit'], 'err')], s['gem_week'] + ': 100% · ' + s['reset_4d8']))
        add_card(panel, card_routerai(lang))
    elif variant == 'spend':
        add_card(panel, card_openai_api(lang))
        add_card(panel, card_routerai(lang))
    elif variant == 'gpu':
        add_card(panel, card_server(lang))
    elif variant == 'stale':
        add_card(panel, card_stale_opencode(lang))
        add_card(panel, card_compact(lang, s['codex'], [('PRO', 'plan'), (s['limit'], 'err')], 'Weekly: 100% · resets in 2d 16h' if lang == 'en' else 'Неделя: 100% · сброс через 2д 16ч', (s['credits'], '2,460.00 cr.' if lang == 'en' else '2 460,00 кр.')))
        add_card(panel, card_routerai(lang))
    elif variant == 'mini':
        add_card(panel, card_opencode(lang))
        add_card(panel, card_failing_codex(lang))
        add_card(panel, card_antigravity(lang))
    else:
        raise ValueError(variant)
    return panel.close_panel()

# ---------- composite marketing images ----------

def brand_lockup(p: Painter, x, y, lang='en', tint=TEXT):
    # made from arc gauges + text; icon tile PNG is pasted separately where available
    p.text(x, y, 'Provider Usage', 20, 'semibold', tint)
    p.text(x + p.tw('Provider Usage', 20, 'semibold') + 7, y + 2, 'for DeepSeek Harness', 17, 'regular', MUTED)

def synthetic_badge(p: Painter, x, y, lang, dark=True):
    text = STR[lang]['synthetic']
    tw = p.tw(text, 12.5, 'semibold')
    w = tw + 41
    p.rr(x, y, w, 29, 14.5, fill=(18, 26, 44, 210) if dark else (255,255,255,230), outline=(59, 130, 246, 120), width=1)
    p.ellipse(x + 11, y + 10.5, 7, 7, fill=TEAL)
    p.text_mid(x + 25, y + 14.1, text, 12.5, 'semibold', (191, 219, 254), anchor='lm')

def rounded_image_shadow_paste(base: Image.Image, img: Image.Image, x, y, width=None):
    w = (img.width // T) if width is None else width
    h = img.height / (T * (width / (img.width // T))) if width is not None else img.height / T
    # use panel resized to requested final width at 2x
    layer = img if width is None else img.resize((int(round(width * T)), int(round(h * T))), Image.Resampling.LANCZOS)
    drop_shadow(base, x, y, int(round(w)), int(round(h)), r=17, alpha=150, blur=26, dy=18)
    base.alpha_composite(layer, (int(round(x * T)), int(round(y * T))))
    return int(round(h))

def gradient_text_layer(size, xy, text, fnt, color_left, color_right, scale=U, anchor='la'):
    # draw text as mask, gradient fill inside bbox
    w, h = size
    mask = Image.new('L', (w, h), 0)
    ImageDraw.Draw(mask).text(xy, text, font=fnt, fill=255, anchor=anchor)
    bbox = mask.getbbox()
    grad = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    if bbox:
        import numpy as np
        x0, y0, x1, y1 = bbox
        xs = np.linspace(0, 1, max(1, x1 - x0))
        cols = np.array(color_left)[None, :] * (1 - xs)[:, None] + np.array(color_right)[None, :] * xs[:, None]
        strip = np.repeat(cols.astype(np.uint8)[None, :, :], max(1, y1 - y0), axis=0)
        region = Image.fromarray(strip, 'RGB').convert('RGBA')
        region.putalpha(mask.crop(bbox))
        grad.paste(region, (x0, y0))
    return grad

def compose_hero(lang: str):
    W, H = 1600, 900
    base = gradient_rgb(W * U, H * U, BG_TOP, BG_BOT)
    add_glow(base, 1370, 240, 360, 330, (37, 99, 235), 85, blur=140)
    add_glow(base, 1120, 740, 390, 290, (20, 184, 166), 55, blur=150)
    add_glow(base, 130, 770, 330, 260, (59, 130, 246), 45, blur=150)
    add_dot_grid(base, 780, 50, 1570, 880, step=30, radius=1.1, alpha=26)
    # brand arcs motif behind UI (subtle)
    add_arcs(base, 1500, 120, [420, 300, 180], [BLUE, TEAL, AMBER], width=2, alpha=52)
    add_arcs(base, 35, 880, [360, 250, 150], [TEAL, BLUE, AMBER], width=2, alpha=40, start=150, end=320)
    p = Painter(base, U)
    # eyebrow
    eyebrow = 'DEEPSEEK HARNESS PLUGIN' if lang == 'en' else 'ПЛАГИН ДЛЯ DEEPSEEK HARNESS'
    ew = p.tw(eyebrow, 15.5, 'semibold') + 62
    p.rr(82, 82, ew, 38, 19, fill=(15, 25, 43, 220), outline=(51, 86, 140, 190), width=1)
    gauge_icon(p, 96, 92, 18, CYAN, 1.8)
    # custom letter spacing for eyebrow
    ex = 121
    for ch in eyebrow:
        p.text(ex, 91, ch, 14.2, 'semibold', (165, 219, 244))
        ex += p.tw(ch, 14.2, 'semibold') + 1.25
    # corner mark
    p.text(W - 82, 94, 'MIT  ·  RU / EN', 16, 'regular', DIM, anchor='ra')
    # headline (gradient second line)
    f1 = font(100, 'bold')
    p.text(80, 165, 'Every limit' if lang == 'en' else 'Все лимиты —', 100 if lang == 'en' else 92, 'bold', TEXT)
    line2 = 'in sight.' if lang == 'en' else 'перед глазами.'
    f2 = font(100 if lang == 'en' else 92, 'bold')
    grad = gradient_text_layer(base.size, (80 * U, 265 * U), line2, f2, (96, 165, 250), (45, 212, 191), scale=U)
    base.alpha_composite(grad)
    # subhead
    if lang == 'en':
        subs = ['Live quotas, balances, spend limits and local GPU health',
                'for every model provider in DeepSeek Harness — in one quiet line.']
        chips = ['7 provider adapters', 'Live RU / EN interface', 'Host-only secrets']
        sub_size, sub_y, sub_step = 29, 415, 43
    else:
        subs = ['Квоты, балансы, лимиты расходов и локальные GPU',
                'для всех провайдеров DeepSeek Harness — в одной строке',
                'над полем ввода.']
        chips = ['7 адаптеров', 'Интерфейс RU / EN', 'Секреты — на хосте']
        sub_size, sub_y, sub_step = 28, 405, 38
    for i, sub in enumerate(subs):
        p.text(86, sub_y + i * sub_step, sub, sub_size, 'regular', (207, 216, 232))
    # chips row
    cx = 86
    for i, text in enumerate(chips):
        tw = p.tw(text, 17, 'semibold')
        w = tw + 46
        p.rr(cx, 545, w, 46, 14, fill=(15, 24, 40, 225), outline=(52, 72, 104, 210), width=1)
        p.ellipse(cx + 16, 561, 12, 12, fill=[BLUE, TEAL, AMBER][i])
        p.text_mid(cx + 36, 567.5, text, 17, 'semibold', (226, 232, 240), anchor='lm')
        cx += w + 12
    # bottom brand line
    p.text(86, 688, 'Live provider telemetry for DeepSeek Harness', 19 if lang == 'en' else 18.5, 'regular', DIM)
    p.rr(84, 730, 520, 48, 12, fill=(13, 21, 37, 235), outline=(41, 59, 86, 230), width=1)
    p.text_mid(102, 753.5, 'github.com/krotname/dsh-opencode-go-usage', 17.2, 'mono', (165, 216, 225), anchor='lm')
    # right popover
    pop = render_popover(lang, 'hero')
    # fit within height 840: top 38
    panel_w = 478
    panel_h = pop.height / (T * (panel_w / 480.0))
    paste_y = max(32, (H - panel_h) / 2 - 2)
    rounded_image_shadow_paste(base, pop, 1032, paste_y, width=panel_w)
    # add tiny floating 'online' label? skip
    save_png(base, ROOT / ('hero-%s.png' % lang))

def compose_og(lang: str):
    W, H = 1200, 630
    base = gradient_rgb(W * U, H * U, BG_TOP, BG_BOT)
    add_glow(base, 1010, 190, 280, 260, (37, 99, 235), 90, blur=120)
    add_glow(base, 850, 540, 300, 230, (20, 184, 166), 55, blur=130)
    add_dot_grid(base, 560, 30, 1190, 620, step=26, radius=1, alpha=24)
    add_arcs(base, 1140, 40, [360, 250, 150], [BLUE, TEAL, AMBER], width=2, alpha=55)
    p = Painter(base, U)
    # icon tile
    icon_path = ROOT / 'icon-512.png'
    if icon_path.exists():
        icon = Image.open(icon_path).convert('RGBA')
        # dark gradient tile
        tile = Image.new('RGBA', (96 * U, 96 * U), (0, 0, 0, 0))
        td = ImageDraw.Draw(tile)
        td.rounded_rectangle((0, 0, 96 * U - 1, 96 * U - 1), radius=24 * U, fill=(16, 27, 46, 255), outline=(57, 87, 130, 255), width=3)
        icon_small = Image.open(icon_path).convert('RGBA')
        # crop transparent margins estimate via bbox
        ibbox = icon_small.getbbox()
        icon_crop = icon_small.crop(ibbox)
        target = int(72 * U)
        ratio = min(target / icon_crop.width, target / icon_crop.height)
        icon_rs = icon_crop.resize((int(icon_crop.width * ratio), int(icon_crop.height * ratio)), Image.Resampling.LANCZOS)
        tile.alpha_composite(icon_rs, ((tile.width - icon_rs.width)//2, (tile.height - icon_rs.height)//2))
        base.alpha_composite(tile, (68 * U, 56 * U))
        p.text(182, 65, 'Provider Usage', 31, 'bold', TEXT)
        p.text(182, 107, 'for DeepSeek Harness', 20, 'regular', MUTED)
    else:
        p.text(70, 62, 'Provider Usage', 31, 'bold', TEXT)
        p.text(70, 104, 'for DeepSeek Harness', 20, 'regular', MUTED)
    # headline
    p.text(68, 202, 'Every limit' if lang == 'en' else 'Все лимиты —', 66 if lang == 'en' else 62, 'bold', TEXT)
    line2 = 'in sight.' if lang == 'en' else 'перед глазами.'
    grad = gradient_text_layer(base.size, (68 * U, 268 * U), line2, font(66 if lang == 'en' else 62, 'bold'), (96, 165, 250), (45, 212, 191), scale=U)
    base.alpha_composite(grad)
    if lang == 'en':
        p.text(72, 376, 'Live quotas, balances, spend limits and', 24, 'regular', (207, 216, 232))
        p.text(72, 409, 'local GPU health — in one quiet line.', 24, 'regular', (207, 216, 232))
    else:
        p.text(72, 376, 'Квоты, балансы, лимиты расходов и GPU', 24, 'regular', (207, 216, 232))
        p.text(72, 409, 'в одной тихой строке DeepSeek Harness.', 24, 'regular', (207, 216, 232))
    # bottom URL
    p.rr(68, 504, 544, 48, 12, fill=(13, 21, 37, 235), outline=(41, 59, 86, 230), width=1)
    p.text_mid(86, 528, 'github.com/krotname/dsh-opencode-go-usage', 17.2, 'mono', (165, 216, 225), anchor='lm')
    # right popover: fit within canvas height with breathing room
    pop = render_popover(lang, 'mini')
    panel_w = 382.0
    panel_h = pop.height / (T * (panel_w / 480.0))
    max_h = H - 34
    if panel_h > max_h:
        panel_w = panel_w * max_h / panel_h
        panel_h = max_h
    paste_y = (H - panel_h) / 2
    rounded_image_shadow_paste(base, pop, 772, paste_y, width=panel_w)
    save_png(base, ROOT / ('og-%s.png' % lang))

# ---------- feature illustrations ----------

FEATURE = {
 'exhausted': {
   'en': {
     'kicker': 'QUOTA EXHAUSTION',
     'title': 'Out of quota?\nStill in control.',
     'sub': 'Exhausted providers collapse to a compact card with the limiting window, reset countdown and any remaining credits or balance.',
     'points': [('Less noise', 'Cards expand again automatically after the limit resets.'), ('Still usable', 'Codex credits stay visible even when the weekly quota is at 100%.')],
   },
   'ru': {
     'kicker': 'ИСЧЕРПАННЫЕ ЛИМИТЫ',
     'title': 'Лимит кончился?\nНо не всё потеряно.',
     'sub': 'Исчерпанные провайдеры сворачиваются в компактную карточку: видны ограничившее окно, таймер сброса и оставшиеся кредиты или баланс.',
     'points': [('Меньше шума', 'Карточка снова раскроется после сброса лимита.'), ('Ещё можно работать', 'Кредиты Codex остаются видны, даже когда недельная квота — 100%.')],
   }
 },
 'spend': {
   'en': {
     'kicker': 'SPEND LIMITS',
     'title': 'See the spend limit\nbefore you cross it.',
     'sub': 'OpenAI API month-to-date spend, monthly limit, amount left to the limit and an honest warning when the limit is not enforced.',
     'points': [('One bar, three numbers', 'Spend, limit and what is left to the limit in one card.'), ('No fake “balance”', 'Prepaid credits are shown only in OpenAI Platform → Billing.')],
   },
   'ru': {
     'kicker': 'ЛИМИТЫ РАСХОДОВ',
     'title': 'Лимит расходов —\nзаранее, не постфактум.',
     'sub': 'Расход OpenAI API за месяц, месячный лимит, остаток до него и честное предупреждение, если лимит не применяется.',
     'points': [('Один бар — три цифры', 'Расход, лимит и остаток до лимита в одной карточке.'), ('Без выдуманного «баланса»', 'Баланс кредитов показывается только в OpenAI Platform → Billing.')],
   }
 },
 'gpu': {
   'en': {
     'kicker': 'LOCAL GPU HEALTH',
     'title': 'Your GPUs,\nnot a mystery.',
     'sub': 'Optional Prometheus metrics show host RAM, load average and every GPU’s VRAM, utilization, temperature and power — in the same popover.',
     'points': [('One server, one card', 'Providers on the same host share a single metrics request.'), ('Only the active model', 'No noisy list of every loaded profile.')],
   },
   'ru': {
     'kicker': 'ЛОКАЛЬНЫЕ GPU',
     'title': 'Локальные GPU —\nпод контролем.',
     'sub': 'Необязательные метрики Prometheus показывают RAM и load average хоста, а также видеопамять, загрузку, температуру и питание каждого GPU — в той же панели.',
     'points': [('Один сервер — одна карточка', 'Провайдеры на одном хосте делят один запрос метрик.'), ('Только активная модель', 'Без шумного списка всех загруженных профилей.')],
   }
 },
 'stale': {
   'en': {
     'kicker': 'STALE-WHILE-ERROR',
     'title': 'A hiccup is not\na blank screen.',
     'sub': 'When a provider times out or rate-limits requests, the last successful numbers stay visible with a warning — and refresh on the next good response.',
     'points': [('Last good data stays', 'A warning chip and hollow warning dot mark a stale reading.'), ('Secrets never reach the browser', 'Credentials resolve on the Host; responses never contain them.')],
   },
   'ru': {
     'kicker': 'STALE-WHILE-ERROR',
     'title': 'Сбой провайдера —\nне пустой экран.',
     'sub': 'Если провайдер не ответил вовремя или ограничил частоту запросов, последние успешные цифры остаются на экране с предупреждением, а следующий refresh возвращает свежие данные.',
     'points': [('Последние удачные данные остаются', 'Метка «Устарело» и полая точка предупреждения показывают устаревшее значение.'), ('Секреты не попадают в браузер', 'Учётные данные остаются на хосте и никогда не возвращаются в ответах.')],
   }
 },
}

def compose_feature(kind: str, lang: str):
    W, H = 1200, 720
    base = gradient_rgb(W * U, H * U, BG_TOP, BG_BOT)
    add_glow(base, 1010, 180, 280, 280, (37, 99, 235), 70, blur=120)
    add_glow(base, 920, 620, 310, 240, (20, 184, 166), 48, blur=130)
    add_dot_grid(base, 650, 40, 1170, 690, step=28, radius=1.05, alpha=22)
    add_arcs(base, 1160, 60, [300, 205, 120], [BLUE, TEAL, AMBER], width=2, alpha=48)
    p = Painter(base, U)
    data = FEATURE[kind][lang]
    synthetic_badge(p, 64, 46, lang)
    # header right mini brand
    p.text(W - 64, 53, 'Provider Usage  ·  DeepSeek Harness', 15.5, 'regular', DIM, anchor='ra')
    # kicker
    p.text(66, 120, data['kicker'], 15.2, 'semibold', CYAN)
    # title
    size = 49 if lang == 'en' else 44
    ty = 152
    for ln in data['title'].split('\n'):
        p.text(64, ty, ln, size, 'bold', TEXT)
        ty += size * 1.14
    # sub
    sy = ty + 14
    for ln in p.wrap(data['sub'], 21.5, 'regular', 560):
        p.text(67, sy, ln, 21.5, 'regular', (203, 213, 225))
        sy += 30
    # callouts
    py = sy + 26
    for title, body in data['points']:
        p.rr(66, py + 1, 30, 30, 9, fill=(20, 34, 55), outline=(43, 76, 113), width=1)
        # small check mark
        p.line(74, py + 16, 79.5, py + 21.5, CYAN, 2.5)
        p.line(79.5, py + 21.5, 89, py + 10.5, CYAN, 2.5)
        p.text(108, py - 1, title, 18.6, 'semibold', TEXT)
        by = py + 26
        for bl in p.wrap(body, 16.4, 'regular', 520):
            p.text(108, by, bl, 16.4, 'regular', MUTED)
            by += 23
        py = by + 20
    # panel
    pop = render_popover(lang, kind)
    panel_w = 480
    panel_h = pop.height / (T * (panel_w / 480.0))
    paste_x = 656
    paste_y = max(50, (H - panel_h) / 2 - 2)
    rounded_image_shadow_paste(base, pop, paste_x, paste_y, width=panel_w)
    save_png(base, ROOT / 'screenshots' / ('feature-%s-%s.png' % (kind, lang)))

# ---------- icon ----------
def render_icon_raster():
    # uses externally rasterized root icon.svg saved at TMP/icon-root-512.png
    src = ROOT / 'icon-512.png'
    if not src.exists():
        raise FileNotFoundError(f'Missing {src}; render icon.svg to icon-512.png first')
    icon = Image.open(src).convert('RGBA')
    # tile with dark gradient
    S = 1024
    tile = gradient_rgb(S, S, (10, 18, 33), (15, 28, 48))
    # radial subtle glow behind mark
    add_glow(tile, 512, 500, 330, 330, (37, 99, 235), 95, blur=140)
    # rounded mask
    mask = Image.new('L', (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, S - 1, S - 1), radius=220, fill=255)
    tile.putalpha(mask)
    # border subtle
    bd = ImageDraw.Draw(tile)
    # paste icon centered 640x640; remove transparent padding safely via bbox
    bbox = icon.getbbox()
    ic = icon.crop(bbox)
    target = 650
    r = min(target / ic.width, target / ic.height)
    ic = ic.resize((int(ic.width * r), int(ic.height * r)), Image.Resampling.LANCZOS)
    tile.alpha_composite(ic, ((S - ic.width)//2, (S - ic.height)//2))
    tile.resize((512, 512), Image.Resampling.LANCZOS).save(ROOT / 'icon-tile-512.png', 'PNG', optimize=True)
    tile.resize((128, 128), Image.Resampling.LANCZOS).save(ROOT / 'icon-tile-128.png', 'PNG', optimize=True)

def main():
    which = set(sys.argv[2:]) if len(sys.argv) > 2 else {'all'}
    render_icon_raster()
    for lang in ('en', 'ru'):
        if 'all' in which or 'hero' in which: compose_hero(lang)
        if 'all' in which or 'og' in which: compose_og(lang)
        for kind in FEATURE:
            if 'all' in which or kind in which or 'features' in which:
                compose_feature(kind, lang)
    print('done ->', ROOT)

if __name__ == '__main__':
    main()