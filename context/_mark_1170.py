# -*- coding: utf-8 -*-
import json, os, re
from datetime import datetime
BASE=os.path.dirname(os.path.abspath(__file__)); ROOT=os.path.dirname(BASE)
LAB="nikispring5"; NOTE="0 处：逐句复核无改动"; LAST_COMMIT="46212d4"
pp=os.path.join(BASE,"_proofread_plan.json"); plan=json.load(open(pp,encoding="utf-8"))
hit=0
for ph in plan["phases"]:
    for ev in ph["events"]:
        if ev["label"]==LAB and ev["seq"]==1170:
            ev["status"]="done"; ev["note"]="已逐行重校："+NOTE; hit+=1
plan["done_total"]+=hit; plan["pending_total"]-=hit
json.dump(plan,open(pp,"w",encoding="utf-8",newline="\n"),ensure_ascii=False,indent=2)
sp=os.path.join(BASE,"_proofread_status.json"); st=json.load(open(sp,encoding="utf-8"))
st["main:"+LAB]={"status":"done","note":"已逐行重校："+NOTE,"date":"2026-12-13"}
json.dump(st,open(sp,"w",encoding="utf-8",newline="\n"),ensure_ascii=False,indent=2)
rp=os.path.join(BASE,"_reread_progress.json"); prog=json.load(open(rp,encoding="utf-8"))
if LAB not in prog["done"]: prog["done"].append(LAB)
prog["cursor_seq"]=1170; prog["cursor_label"]=LAB; prog["done_count"]=len(prog["done"])
prog["remaining_main"]-=hit; prog["last_commit"]=LAST_COMMIT
json.dump(prog,open(rp,"w",encoding="utf-8",newline="\n"),ensure_ascii=False,indent=2)
cp=os.path.join(ROOT,"翻译校对清单.md"); text=open(cp,encoding="utf-8").read(); n=0
for line in text.split("\n"):
    if line.startswith("* [ ] ") and (" "+LAB+" ｜ ") in line:
        new=line.replace("* [ ]","* [x]",1).replace(" ｜ 未逐行重校（原机检状态作废）"," ｜ 已逐行重校")
        if new!=line: text=text.replace(line,new); n+=1
text=re.sub(r"清单内已完成 \d+ 个；另有清单外事件 cowboyx 已完成，当前总进度 \d+ 个。",f"清单内已完成 {plan['done_total']} 个；另有清单外事件 cowboyx 已完成，当前总进度 {len(prog['done'])} 个。",text)
text=re.sub(r"(\| 1364 \| 342105 \| )\d+( \| 进行中 \|)",rf"\g<1>{plan['done_total']}\g<2>",text)
text=re.sub(r"生成时间：\d{4}-\d{2}-\d{2} \d{2}:\d{2}","生成时间："+datetime.now().strftime("%Y-%m-%d %H:%M"),text,count=1)
open(cp,"w",encoding="utf-8",newline="\n").write(text)
print("hit",hit,"done",plan["done_total"],"pending",plan["pending_total"],"marked",n,"x",text.count("* [x]"),"left",text.count("* [ ]"),"progress",len(prog["done"]),"remaining",prog["remaining_main"])
