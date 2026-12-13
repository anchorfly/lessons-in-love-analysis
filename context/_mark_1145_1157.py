# -*- coding: utf-8 -*-
import json, os, re
from datetime import datetime
BASE=os.path.dirname(os.path.abspath(__file__)); ROOT=os.path.dirname(BASE)
START,END=1145,1157; LAST_COMMIT="619e07f"
items=[
 ("dormwarsfive8","2 处：《日常工作》正式译名、service dog 改服务犬"),
 ("dormwarsfive9","3 处：既然 Makoto、上法、高峰低谷"),
 ("dormwarsfive10","3 处：够努力争取、魂都没了、不难吧"),
 ("dormwarsfiveio1","4 处：该问你是谁、已经这么硬、Io 撬锁、我没份"),
 ("dormwarsfiverin1","3 处：给您做什么、银背大猩猩、最新一任"),
 ("dormwarsfive11","1 处：念头先留着"),
 ("dormwarsfive12","4 处：全班四分之一、没被插到、侄女、玩寸止"),
 ("dormwarsfive13","0 处：逐句复核无改动"),
 ("nodokathontwo1","2 处：那我不参赛、问道引号"),
 ("nodokathontwo2","1 处：让她先上"),
 ("nodokathontwo3","1 处：孤零零的酒店"),
 ("dormwarsfive14","1 处：赢了就嘚瑟"),
 ("ayanespring2","1 处：饥不择食")]
labels=[x[0] for x in items]; notes=dict(items)
pp=os.path.join(BASE,"_proofread_plan.json"); plan=json.load(open(pp,encoding="utf-8"))
old_done,old_pending=plan["done_total"],plan["pending_total"]; hit=0
for ph in plan["phases"]:
    for ev in ph["events"]:
        if ev["label"] in notes and START<=ev["seq"]<=END:
            ev["status"]="done"; ev["note"]="已逐行重校："+notes[ev["label"]]; hit+=1
plan["done_total"]=old_done+hit; plan["pending_total"]=old_pending-hit
json.dump(plan,open(pp,"w",encoding="utf-8",newline="\n"),ensure_ascii=False,indent=2)
print("plan hits",hit,"done",plan["done_total"],"pending",plan["pending_total"])
sp=os.path.join(BASE,"_proofread_status.json"); st=json.load(open(sp,encoding="utf-8"))
for lab in labels: st["main:"+lab]={"status":"done","note":"已逐行重校："+notes[lab],"date":"2026-12-13"}
json.dump(st,open(sp,"w",encoding="utf-8",newline="\n"),ensure_ascii=False,indent=2)
rp=os.path.join(BASE,"_reread_progress.json"); prog=json.load(open(rp,encoding="utf-8"))
for lab in labels:
    if lab not in prog["done"]: prog["done"].append(lab)
prog["cursor_seq"]=END; prog["cursor_label"]=labels[-1]; prog["done_count"]=len(prog["done"])
prog["remaining_main"]-=hit; prog["last_commit"]=LAST_COMMIT
json.dump(prog,open(rp,"w",encoding="utf-8",newline="\n"),ensure_ascii=False,indent=2)
cp=os.path.join(ROOT,"翻译校对清单.md"); text=open(cp,encoding="utf-8").read(); n=0
for line in text.split("\n"):
    for lab in labels:
        if line.startswith("* [ ] ") and (" "+lab+" ｜ ") in line:
            new=line.replace("* [ ]","* [x]",1).replace(" ｜ 未逐行重校（原机检状态作废）"," ｜ 已逐行重校")
            if new!=line: text=text.replace(line,new); n+=1
text=re.sub(r"清单内已完成 \d+ 个；另有清单外事件 cowboyx 已完成，当前总进度 \d+ 个。",f"清单内已完成 {plan['done_total']} 个；另有清单外事件 cowboyx 已完成，当前总进度 {len(prog['done'])} 个。",text)
text=re.sub(r"(\| 1364 \| 342105 \| )\d+( \| 进行中 \|)",rf"\g<1>{plan['done_total']}\g<2>",text)
text=re.sub(r"生成时间：\d{4}-\d{2}-\d{2} \d{2}:\d{2}","生成时间："+datetime.now().strftime("%Y-%m-%d %H:%M"),text,count=1)
open(cp,"w",encoding="utf-8",newline="\n").write(text)
print("marked",n,"done",text.count("* [x]"),"left",text.count("* [ ]"),"progress",len(prog["done"]),"remaining_main",prog["remaining_main"])
