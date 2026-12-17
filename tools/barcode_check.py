# Checks real barcode lookups (Open Food Facts and USDA branded foods) from GitHub's machines.
import json, urllib.request, urllib.error
H = {'User-Agent': 'Seventy app barcode check', 'Origin': 'https://localhost'}
def get(u):
    try:
        r = urllib.request.urlopen(urllib.request.Request(u, headers=H), timeout=30)
        return r.status, dict(r.headers), json.loads(r.read() or b'null')
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), None
    except Exception as e:
        return 'ERR ' + str(e)[:80], {}, None
CODES = ['049000006346', '0049000006346', '016000275287', '0016000275287', '5449000000996', '04963406', '049000028911', '071068021007', '073990010113', '041196910759', '722252100900', '038000138416']
for c in CODES:
    st, h, j = get(f'https://world.openfoodfacts.org/api/v2/product/{c}.json?fields=code,product_name,brands,nutriments,serving_size,serving_quantity,quantity,product_quantity')
    p = (j or {}).get('product') or {}
    n = p.get('nutriments') or {}
    print('OFF', c, st, 'status', (j or {}).get('status'), '| CORS', h.get('Access-Control-Allow-Origin') or h.get('access-control-allow-origin'), '|', p.get('code'), p.get('brands'), p.get('product_name'), '| serving', p.get('serving_size'), p.get('serving_quantity'), '| qty', p.get('quantity'), '| kcal_s', n.get('energy-kcal_serving'), 'kcal100', n.get('energy-kcal_100g'), 'kJ100', n.get('energy_100g'), n.get('energy_unit'), 'prot100', n.get('proteins_100g'))
for c in ['016000275287', '049000006346', '722252100900', '038000138416', '04963406']:
    st, h, j = get(f'https://api.nal.usda.gov/fdc/v1/foods/search?api_key=DEMO_KEY&dataType=Branded&pageSize=3&query={c}')
    foods = (j or {}).get('foods') or []
    print('FDC', c, st, '| CORS', h.get('Access-Control-Allow-Origin') or h.get('access-control-allow-origin'), '| limit left', h.get('X-RateLimit-Remaining') or h.get('x-ratelimit-remaining'), '|', [(f.get('gtinUpc'), f.get('brandName') or f.get('brandOwner'), f.get('description'), f.get('servingSize'), f.get('servingSizeUnit'), f.get('householdServingFullText'), [(x.get('nutrientNumber'), x.get('value'), x.get('unitName')) for x in f.get('foodNutrients', []) if x.get('nutrientNumber') in ('208', '203', '268')]) for f in foods[:2]])
