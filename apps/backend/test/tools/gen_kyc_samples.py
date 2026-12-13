"""Makes sample driver documents with NEW valid numbers (the same PAN or licence cannot be registered twice).
Usage: python3 gen_kyc_samples.py OUT_DIR SEED "FULL NAME"   -> writes pan, licence, aadhaar, rc, insurance, plate and values.json
Face photos for the selfie step are computer-generated faces from the open-source Human library samples:
https://github.com/vladmandic/human/tree/main/samples/in  (cgi-model-1.jpg -> face1.jpg, cgi-model-3.jpg -> face3.jpg). Put them next to the set folders.
Then run: E2E_ASSETS=<folder holding setA setB setC face1.jpg face3.jpg> playwright test test/browser/driverEndToEnd.spec.js"""
import sys, random, json, os
from PIL import Image, ImageDraw, ImageFont
out = sys.argv[1]; seed = sys.argv[2]; name = sys.argv[3].upper()
rnd = random.Random(seed)
os.makedirs(out, exist_ok=True)
F = lambda s, b=False: ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans%s.ttf' % ('-Bold' if b else ''), s)
BG = (236, 241, 246)
def card(path, lines, size=(1000, 400)):
    im = Image.new('RGB', size, BG); d = ImageDraw.Draw(im)
    y = 30
    for t in lines:
        d.text((40, y), t, fill=(20, 24, 33), font=F(38)); y += 62
    im.save(path)
L = 'ACDEFLMNPRTUVWXY'
D = '0123456789'
pan = ''.join(rnd.choice(L) for _ in range(3)) + 'P' + name[0] + ''.join(rnd.choice('1234679') for _ in range(4)) + rnd.choice(L)
lic = 'TS09 %d%07d' % (rnd.choice([2016, 2018, 2019, 2021]), rnd.randint(1000000, 9999999))
# Verhoeff-valid Aadhaar
d_ = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]]
p_ = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]]
inv = [0,4,3,2,1,5,6,7,8,9]
def vcheck(num):
    c = 0
    for i, ch in enumerate(reversed(num)):
        c = d_[c][p_[(i + 1) % 8][int(ch)]]
    return str(inv[c])
base = str(rnd.randint(2, 9)) + ''.join(rnd.choice(D) for _ in range(10))
aad = base + vcheck(base)
SD = '12345679'
veh = 'TS' + rnd.choice(SD) + rnd.choice(SD) + rnd.choice('ABEKLMNPRSTUVW') + rnd.choice('ABEKLMNPRSTUVW') + ''.join(rnd.choice(SD) for _ in range(4))
chassis = 'MAT' + ''.join(rnd.choice(D) for _ in range(6)) + 'HJ' + ''.join(rnd.choice(D) for _ in range(6))
engine = '497TC' + ''.join(rnd.choice(D) for _ in range(8))
pol = 'OG-24-%04d-%04d-%04d' % (rnd.randint(1000, 9999), rnd.randint(1000, 9999), rnd.randint(1, 9999))
dob = '14-03-1992'
card(f'{out}/pan.png', ['INCOME TAX DEPARTMENT', 'Permanent Account Number', pan, 'Name: ' + name, 'Date of Birth: 14/03/1992'], (1000, 380))
card(f'{out}/licence.png', ['INDIAN UNION DRIVING LICENCE', 'Telangana State', 'DL No: ' + lic, 'Name: ' + name, 'DOB: 14-03-1992', 'Valid Till: 13-03-2039', 'Class: LMV  MCWG'], (1000, 504))
card(f'{out}/aadhaar.png', ['Government of India', 'AADHAAR', 'Name: ' + name.title(), 'DOB: 14/03/1992', ' '.join([aad[:4], aad[4:8], aad[8:]])], (1000, 380))
card(f'{out}/rc.png', ['CERTIFICATE OF REGISTRATION', 'Regn No: ' + veh, 'Owner Name: ' + name, 'Chassis No: ' + chassis, 'Engine No: ' + engine, 'Regn Validity: 20-06-2034'], (1000, 442))
card(f'{out}/insurance.png', ['MOTOR INSURANCE POLICY', 'Policy No: ' + pol, 'Vehicle: ' + veh, 'Period of insurance', 'From 01-04-2026 To 31-03-2027'], (1000, 380))
# plate photo
im = Image.new('RGB', (900, 500), (94, 123, 94)); d = ImageDraw.Draw(im)
d.rectangle([120, 140, 780, 390], fill=(62, 70, 158)); d.rectangle([230, 225, 670, 325], fill=(250, 250, 243)); d.text((250, 255), veh, fill=(8, 8, 8), font=F(48, True))
im.save(f'{out}/plate.png')
json.dump({'pan': pan, 'licence': lic, 'aadhaar': aad, 'vehicle': veh, 'name': name}, open(f'{out}/values.json', 'w'))
print(json.dumps({'pan': pan, 'licence': lic, 'aadhaar_last4': aad[-4:], 'vehicle': veh}))
