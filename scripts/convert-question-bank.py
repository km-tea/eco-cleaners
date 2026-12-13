"""Convert the teacher's question workbook to the game's stable JSON schema.
Keeps sheet order, row order, source wording, and source answer fields unchanged.
Usage: python scripts/convert-question-bank.py path/to/과목별_문항_정답표.xlsx
"""
import json, sys
from pathlib import Path
import openpyxl

source = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('과목별_문항_정답표.xlsx')
output = Path(__file__).resolve().parents[1] / 'server' / 'data' / 'question-bank.json'
wb = openpyxl.load_workbook(source, data_only=True)
items=[]
for subject in ['국어','수학','사회','과학','영어']:
    ws=wb[subject]
    headers=[c.value for c in ws[1]]
    for row in ws.iter_rows(min_row=2, values_only=True):
        if not row[0] or not row[6]:
            continue
        d=dict(zip(headers,row))
        choices=[d.get(f'보기{i}') for i in range(1,6)]
        choices=[str(x) for x in choices if x is not None and str(x).strip()]
        items.append({
            'id':f"{subject}-{d['번호']}", 'subject':subject,
            'number':d['번호'], 'semester':d['학기'], 'floor':d['층'],
            'unit':d['단원'], 'difficulty':d['난이도'], 'type':d['유형'],
            'question':d['문제'], 'passage':d['지문'], 'choices':choices,
            'answer':d['정답'], 'answerChoiceNumber':d['정답 보기 번호'],
            'media':d['그림·듣기']
        })
output.parent.mkdir(parents=True,exist_ok=True)
output.write_text(json.dumps(items,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
print(f'Wrote {len(items)} questions to {output}')
