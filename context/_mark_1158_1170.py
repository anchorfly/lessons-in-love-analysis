# -*- coding: utf-8 -*-
import json, os, re
from datetime import datetime
BASE=os.path.dirname(os.path.abspath(__file__)); ROOT=os.path.dirname(BASE)
START,END=1158,1170; LAST_COMMIT="46212d4"
items=[
 ("ayanespring3","3 处：还在呢、做不到两处"),
 ("mayaspring1","17 处：引号统一、废物当、下完手、挨揍、粗暴方向"),
 ("mayaspring2","13 处：引号统一、章鱼烧盒、受罪、哎"),
 ("mayaspring3","10 处：引号统一、忍得住吗、魂都没了、教过你、高潮、说得容易"),
 ("saraspring3","1 处：交换提议方向"),
 ("saraspring4","2 处：射改高潮两处"),
 ("saraspring5","2 处：停止做爱、更大一些"),
 ("yukispring3","5 处：闯荡世界、可悲地步、三套各一次、怎么不抽、死在她面前"),
 ("yukispring4","2 处：配得上活着、好、好吧"),
 ("nikispring4","1 处：您改你"),
 ("amispring2","11 处：真的吗、公关灾难、接受者、有约、我回来、改变标记、哥、当然需要、姐妹法、靠自慰"),
 ("norikospring3","1 处：你的人生"),
 ("ayanespring3b","0 处：占位不参与")]
items=[x for x in items if x[0] in ["ayanespring3","mayaspring1","mayaspring2","mayaspring3","saraspring3","saraspring4","saraspring5","yukispring3","yukispring4","nikispring4","amispring2","norikospring3"]]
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
