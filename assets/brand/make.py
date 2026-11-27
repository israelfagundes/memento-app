"""Gera o ícone e os assets de splash do Memento a partir de uma única marca:
cinco barras de onda sonora que desenham um "M". Rode: python3 assets/brand/make.py
A mesma geometria está em src/theme/brand.ts (MARK_BARS) para a animação de abertura."""
import pathlib, subprocess

HERE = pathlib.Path(__file__).parent
IMG = HERE.parent / 'images'
INK, PAPER = '#0D0D0D', '#ECECEC'
# (topo, base) de cada barra, em fração da altura da marca.
BARS = [(0, 1), (0.06, 0.62), (0.22, 0.80), (0.06, 0.62), (0, 1)]

def mark(cx, cy, size, color):
    """Marca centrada em (cx, cy), cabendo num quadrado `size`."""
    n = len(BARS)
    bar = size * 0.145
    gap = (size - n * bar) / (n - 1)
    x0, y0 = cx - size / 2, cy - size / 2
    return '\n  '.join(
        f'<rect x="{x0 + i * (bar + gap):.1f}" y="{y0 + t * size:.1f}" width="{bar:.1f}" height="{(b - t) * size:.1f}" rx="{bar / 2:.1f}" fill="{color}"/>'
        for i, (t, b) in enumerate(BARS)
    )

def svg(w, h, body, bg=None):
    back = f'<rect width="{w}" height="{h}" fill="{bg}"/>' if bg else ''
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">\n  {back}\n  {body}\n</svg>\n'

def render(name, content, size):
    src = HERE / f'{name}.svg'
    src.write_text(content)
    subprocess.run(['rsvg-convert', '-w', str(size), '-h', str(size), '-o', str(IMG / f'{name}.png'), str(src)], check=True)

S = 1024
# Ícone legado (quadrado cheio; o launcher aplica a máscara).
render('icon', svg(S, S, mark(S / 2, S / 2, 440, PAPER), bg=INK), S)
# Ícone adaptativo: fundo sólido + marca dentro da zona segura (66% central).
render('android-icon-background', svg(S, S, '', bg=INK), S)
render('android-icon-foreground', svg(S, S, mark(S / 2, S / 2, 400, PAPER)), S)
render('android-icon-monochrome', svg(S, S, mark(S / 2, S / 2, 400, '#FFFFFF')), S)
# Splash: só a marca, sobre o fundo do tema (claro: tinta; escuro: papel).
render('splash-icon', svg(S, S, mark(S / 2, S / 2, 640, INK)), S)
render('splash-icon-dark', svg(S, S, mark(S / 2, S / 2, 640, PAPER)), S)
# Fonte da marca isolada, para reuso.
(HERE / 'memento-mark.svg').write_text(svg(512, 512, mark(256, 256, 512, INK)))
print('ok')
