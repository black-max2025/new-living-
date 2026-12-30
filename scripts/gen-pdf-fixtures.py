# Generates SYNTHETIC test PDFs into /tmp/fx (used by test-pdf-convert.js). Needs reportlab + Pillow; run from the repo root.
import os
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from PIL import Image, ImageDraw
os.makedirs('/tmp/fx', exist_ok=True)
pdfmetrics.registerFont(TTFont('Amiri', 'web-src/fonts/Amiri-Regular.ttf'))
ok = ['الحمد لله رب العالمين', 'هذا كتاب جميل في التاريخ القديم', 'ذهب الولد الى المدرسة في الصباح', 'العلم نور والجهل ظلام دامس', 'قال المعلم للطلاب اقرأوا الدرس']
bad = ['اجلزء الأول من امللحتويات واملؤلف', 'قال إىل املدينة يف الصباح الباكر', 'امللحتويات املشهرة املؤلف املنتحدة']
def img(path):
    im = Image.new('L', (800, 1000), 255); d = ImageDraw.Draw(im)
    for i in range(8): d.rectangle([60, 80 + i * 100, 740, 120 + i * 100], fill=30)
    im.save(path)
def mk(path, pages):
    c = canvas.Canvas(path, pagesize=(595, 842))
    for i, (k, t) in enumerate(pages, 1):
        if k == 'n':
            c.setFont('Amiri', 16)
            for j in range(10): c.drawRightString(540, 780 - j * 30, t[(i + j) % len(t)][::-1])   # real Arabic PDFs store VISUAL order; pdf.js turns it back to logical
        elif k == 'lat':
            c.setFont('Helvetica', 14)
            for j in range(10): c.drawString(50, 780 - j * 30, 'Latin sample line %d on page %d of the test' % (j, i))
        elif k in ('s', 'sl'):
            p = '/tmp/fx/s%d.png' % i; img(p); c.drawImage(p, 0, 0, 595, 842)
            if k == 'sl': c.setFont('Helvetica', 8); c.drawString(20, 10, 'Scanned by synthetic lab number 1234')
        c.showPage()
    c.save()
scan = {5, 17, 33, 48, 60, 72, 99}
mk('/tmp/fx/mixed100.pdf', [('s', 0) if i in scan else ('n', ok) for i in range(1, 101)])
mk('/tmp/fx/scan4.pdf', [('s', 0)] * 4)
mk('/tmp/fx/corrupt.pdf', [('n', ok), ('n', ok), ('n', bad), ('sl', 0), ('n', ok)])
mk('/tmp/fx/latin.pdf', [('lat', 0)] * 3)
mk('/tmp/fx/sameA.pdf', [('n', ok), ('s', 0), ('n', ok)])
mk('/tmp/fx/sameB.pdf', [('n', ['نص مختلف تماما في هذا الملف الثاني', 'كلمات اخرى عن الجغرافيا والمدن']), ('s', 0), ('n', ok)])
