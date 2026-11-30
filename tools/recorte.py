"""Recorte de camisetas sobre fundo de estúdio (cinza/bege liso ou com degradê).
Modelo de fundo por superfície suave + GrabCut + borda suavizada + descontaminação de cor."""
import numpy as np, cv2
from scipy import ndimage
from PIL import Image

def fit_bg(img, border):
    h, w = img.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    xs, ys = xx[border] / w, yy[border] / h
    A = np.stack([np.ones_like(xs), xs, ys, xs*xs, ys*ys, xs*ys], 1)
    Xf, Yf = xx / w, yy / h
    full = np.stack([np.ones_like(Xf), Xf, Yf, Xf*Xf, Yf*Yf, Xf*Yf], -1)
    bg = np.zeros_like(img, dtype=np.float32)
    for c in range(3):
        v = img[..., c][border].astype(np.float32)
        keep = np.ones_like(v, bool)
        for _ in range(3):  # robusto: descarta pontos fora da curva (sombra, objetos)
            coef, *_ = np.linalg.lstsq(A[keep], v[keep], rcond=None)
            r = np.abs(A @ coef - v); keep = r < max(3.0, np.percentile(r, 85) * 2)
        bg[..., c] = full @ coef
    return bg

def cut(path, max_side=1400, shadow=True, hem=False):
    pil = Image.open(path).convert("RGB")
    s = min(1.0, max_side / max(pil.size))
    if s < 1: pil = pil.resize((round(pil.width*s), round(pil.height*s)), Image.LANCZOS)
    img = np.asarray(pil).astype(np.float32)
    h, w = img.shape[:2]
    bw = max(6, int(min(h, w) * 0.025))
    sides = {"t": (slice(0, bw), slice(None)), "b": (slice(h-bw, h), slice(None)), "l": (slice(None), slice(0, bw)), "r": (slice(None), slice(w-bw, w))}
    border = np.zeros((h, w), bool)
    for sl in sides.values(): border[sl] = True
    bg = fit_bg(img, border)
    # lado tocado pela peça (barra encostando na borda): fora do modelo de fundo
    d0 = np.sqrt(((img - bg) ** 2).sum(-1))
    med = np.median(d0[border])
    for k, sl in sides.items():
        if (d0[sl] > max(18, med * 4)).mean() > 0.12:
            border[sl] = False
    for k in "tblr":
        pass
    # refaz o fundo só com os lados limpos
    bg = fit_bg(img, border)
    diff = np.sqrt(((img - bg) ** 2).sum(-1))
    lum = img.mean(-1); bgl = bg.mean(-1)
    sat = img.max(-1) - img.min(-1)
    noise = np.percentile(diff[border], 95)
    thr = max(6.0, noise * 2.2)
    # sombra: mais escura que o fundo, sem cor e em degradê suave -> não é peça
    grad = cv2.Laplacian(cv2.GaussianBlur(lum, (0, 0), 1.2), cv2.CV_32F)
    g8 = cv2.GaussianBlur(img.astype(np.uint8), (0, 0), 1.4)
    edges = cv2.Canny(g8, 12, 32) > 0
    edges[border] = False
    cand = (diff > thr) | ndimage.binary_dilation(edges, iterations=2)
    cand = ndimage.binary_closing(cand, iterations=6)
    cand = ndimage.binary_fill_holes(cand)
    cand = ndimage.binary_opening(cand, iterations=4)
    lab, n = ndimage.label(cand)
    if n == 0: raise RuntimeError("nada encontrado: " + path)
    sizes = ndimage.sum(cand, lab, range(1, n + 1))
    obj = ndimage.binary_fill_holes(lab == (np.argmax(sizes) + 1))

    inner0 = ndimage.binary_erosion(obj, iterations=max(8, int(min(h, w)*0.03)))
    shirt_l = np.median(lum[inner0]) if inner0.any() else 255
    bg_l = np.median(bgl[obj])
    dark = shirt_l < bg_l * 0.62
    if dark:
        # peça escura ou colorida sobre fundo claro: separa pelo brilho, sombra e luz do fundo ficam de fora
        t = shirt_l + 0.38 * (bg_l - shirt_l)
        lb = cv2.GaussianBlur(lum, (0, 0), 1.0)
        fg = lb < t
        fg = ndimage.binary_opening(fg, iterations=2)
        lab, n = ndimage.label(fg); sizes = ndimage.sum(fg, lab, range(1, n + 1))
        fg = ndimage.binary_fill_holes(lab == (np.argmax(sizes) + 1))
        return finish(img, fg)
    print("  modo claro" if shirt_l > bg_l * 1.095 else "  modo grabcut", round(float(shirt_l)), round(float(bg_l)))
    m = np.full((h, w), cv2.GC_PR_BGD, np.uint8)
    m[obj] = cv2.GC_PR_FGD
    m[ndimage.binary_erosion(obj, iterations=max(8, int(min(h, w)*0.02)))] = cv2.GC_FGD
    m[~ndimage.binary_dilation(obj, iterations=max(10, int(min(h, w)*0.03)))] = cv2.GC_BGD
    m[border] = cv2.GC_BGD
    if shadow:  # sombra suave e sem cor perto do fundo: provável fundo
        sh = (lum < bgl - 3) & (sat < 18) & (diff < thr * 3.2) & (np.abs(grad) < 1.2) & ~ndimage.binary_erosion(obj, iterations=6)
        m[sh & (m == cv2.GC_PR_FGD)] = cv2.GC_PR_BGD
    bgd = np.zeros((1, 65), np.float64); fgd = np.zeros((1, 65), np.float64)
    cv2.grabCut(img.astype(np.uint8)[..., ::-1].copy(), m, None, bgd, fgd, 6, cv2.GC_INIT_WITH_MASK)
    fg = (m == cv2.GC_FGD) | (m == cv2.GC_PR_FGD)

    if hem:
        # barra da camiseta: em cada coluna, corta abaixo da maior queda de claro->escuro na parte de baixo
        ys, xs = np.where(fg); y0, y1 = ys.min(), ys.max()
        sm = cv2.GaussianBlur(lum, (0, 0), 1.5)
        drop = np.zeros_like(sm); drop[:-4] = sm[:-4] - sm[4:]
        top = int(y0 + (y1 - y0) * 0.72)
        cols = np.where(fg.any(0))[0]
        hy = []
        for x in cols:
            d = drop[top:y1 + 1, x]
            strong = np.where(d > max(6.0, d.max() * 0.45))[0]
            hy.append(top + (int(strong.max()) if len(strong) else int(np.argmax(d))))
        hy = np.array(hy, float)
        hy = ndimage.median_filter(hy, size=max(9, len(cols) // 40) | 1)
        for x, yy in zip(cols, hy): fg[int(yy) + 3:, x] = False
        # sombra que vaza para os lados embaixo: limita à largura do tronco
        band_rows = fg[int(y0 + (y1 - y0) * 0.58):int(y0 + (y1 - y0) * 0.70)]
        cx = np.where(band_rows.any(0))[0]
        if len(cx):
            side = np.zeros_like(fg); side[top:, :max(cx.min() - 2, 0)] = True; side[top:, cx.max() + 3:] = True
            fg &= ~(side & (lum < bgl - 2))
    if shadow:
        # sombra no chão: mais escura que o fundo, mesma cor do fundo, lisa; some a partir do fundo para dentro
        chroma = np.abs(img / np.maximum(lum, 1)[..., None] - bg / np.maximum(bgl, 1)[..., None]).max(-1)
        tex = ndimage.uniform_filter(lum, 5); tex = np.sqrt(np.maximum(ndimage.uniform_filter(lum*lum, 5) - tex*tex, 0))
        shl = (lum < bgl * 0.99) & (lum > bgl * 0.38) & (chroma < 0.035) & (tex < 4.5)
        ys, xs = np.where(fg); y0, y1 = ys.min(), ys.max()
        zone = np.zeros_like(fg); zone[int(y0 + (y1 - y0) * 0.62):] = True
        seeds = shl & ndimage.binary_dilation(~fg, iterations=2) & zone
        grow = ndimage.binary_propagation(seeds, mask=shl & zone)
        fg &= ~grow
    # sombra projetada ao lado do tronco (embaixo da manga): mais escura que o fundo, fora da largura do tronco
    ys, xs = np.where(fg)
    if len(ys):
        y0, y1 = ys.min(), ys.max()
        tr = fg[int(y0 + (y1 - y0) * 0.78):int(y0 + (y1 - y0) * 0.92)]
        cx = np.where(tr.mean(0) > 0.5)[0]
        if len(cx):
            chroma = np.abs(img / np.maximum(lum, 1)[..., None] - bg / np.maximum(bgl, 1)[..., None]).max(-1)
            out_side = np.zeros_like(fg); out_side[int(y0 + (y1 - y0) * 0.35):, :cx.min()] = True; out_side[int(y0 + (y1 - y0) * 0.35):, cx.max() + 1:] = True
            shl = out_side & fg & (lum < bgl - 2) & (chroma < 0.04)
            fg &= ~ndimage.binary_propagation(shl & ndimage.binary_dilation(~fg, iterations=2), mask=shl)
    bright = shirt_l > bg_l * 1.095
    if bright:
        # peça clara sobre fundo bem mais escuro: sombra (mais escura que o fundo) não pode ser peça
        t = bg_l + 0.30 * (shirt_l - bg_l)
        br = (cv2.GaussianBlur(lum, (0, 0), 1.0) > t) | (cv2.GaussianBlur(sat, (0, 0), 1.0) > 22)
        br = ndimage.binary_closing(br, iterations=4)
        br = ndimage.binary_fill_holes(br)
        fg &= ndimage.binary_dilation(br, iterations=3)
    # gola: fecha o recorte da parte de dentro da gola, só no topo
    ys, xs = np.where(fg)
    if len(ys):
        y0, y1 = ys.min(), ys.max(); cut_y = int(y0 + (y1 - y0) * 0.16)
        rc = max(6, int(min(h, w) * 0.03))
        closed = cv2.morphologyEx(fg.astype(np.uint8), cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2*rc+1, 2*rc+1))) > 0
        fg[:cut_y] |= closed[:cut_y]
    # remove pontas finas que sobram (sombra/fiapos), sem mexer no formato da peça
    r = max(4, int(min(h, w) * 0.011))
    fg = cv2.morphologyEx(fg.astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2*r+1, 2*r+1))) > 0
    fg = ndimage.binary_opening(fg, iterations=2)
    lab, n = ndimage.label(fg); sizes = ndimage.sum(fg, lab, range(1, n + 1))
    fg = ndimage.binary_fill_holes(lab == (np.argmax(sizes) + 1))
    return finish(img, fg)

def finish(img, fg):
    # contorno liso: sem serrilhado nem picotado
    f = cv2.GaussianBlur(fg.astype(np.float32), (0, 0), 2.2)
    fg = f > 0.55
    fg = ndimage.binary_fill_holes(fg)
    alpha = cv2.GaussianBlur(fg.astype(np.float32), (0, 0), 0.9)
    alpha = np.clip((alpha - 0.08) / 0.84, 0, 1)
    # descontaminação: borda pega a cor da peça, não o cinza do fundo
    inner = ndimage.binary_erosion(fg, iterations=3)
    _, (iy, ix) = ndimage.distance_transform_edt(~inner, return_indices=True)
    band = fg & ~inner | ((alpha > 0) & ~fg)
    out = img.copy()
    out[band] = img[iy[band], ix[band]]
    rgba = np.dstack([np.clip(out, 0, 255), alpha * 255]).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")

def norm(o, W=900, H=1125, fill=0.92):
    o = o.crop(o.getbbox()); s = min(W*fill/o.width, H*fill/o.height)
    o = o.resize((round(o.width*s), round(o.height*s)), Image.LANCZOS)
    c = Image.new("RGBA", (W, H), (0, 0, 0, 0)); c.alpha_composite(o, ((W-o.width)//2, (H-o.height)//2)); return c
