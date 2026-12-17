# Downloads USDA FoodData Central "Survey (FNDDS)" foods: everyday foods with household portions.
# Run by .github/workflows/usda.yml. Output: usda-survey.json (name, category, kcal and protein per 100 g, portions).
import io, json, re, sys, urllib.request, zipfile
UA = {'User-Agent': 'Mozilla/5.0 (Seventy app data build)'}
def get(u):
    return urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=120).read()
cands = []
try:
    html = get('https://fdc.nal.usda.gov/download-datasets').decode('utf8', 'ignore')
    cands += sorted(set(re.findall(r'(?:https://fdc\.nal\.usda\.gov)?/fdc-datasets/FoodData_Central_survey_food_json_[0-9-]+\.zip', html)), reverse=True)
except Exception as e:
    print('page failed', e)
cands += ['/fdc-datasets/FoodData_Central_survey_food_json_2024-10-31.zip', '/fdc-datasets/FoodData_Central_survey_food_json_2022-10-28.zip']
data = None
for c in cands:
    u = c if c.startswith('http') else 'https://fdc.nal.usda.gov' + c
    try:
        print('trying', u); data = get(u); print('got', len(data)); src = u; break
    except Exception as e:
        print('failed', e)
if not data: sys.exit('no data')
z = zipfile.ZipFile(io.BytesIO(data))
name = [n for n in z.namelist() if n.endswith('.json')][0]
j = json.loads(z.read(name))
foods = j.get('SurveyFoods') or next(v for v in j.values() if isinstance(v, list))
out = []
for f in foods:
    kc = pr = None
    for n in f.get('foodNutrients', []):
        num = str((n.get('nutrient') or {}).get('number', ''))
        if num == '208': kc = n.get('amount')
        if num == '203': pr = n.get('amount')
    if kc is None: continue
    por = [[p.get('portionDescription') or '', p.get('gramWeight')] for p in f.get('foodPortions', []) if p.get('gramWeight')]
    cat = (f.get('wweiaFoodCategory') or {}).get('wweiaFoodCategoryDescription', '')
    out.append([f.get('description', ''), cat, round(kc, 1), round(pr or 0, 2), por])
json.dump({'source': src, 'count': len(out), 'foods': out}, open('usda-survey.json', 'w'), separators=(',', ':'))
print('foods', len(out))
