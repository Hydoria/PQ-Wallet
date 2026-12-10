import json, glob, os, sys
from jsonschema import Draft202012Validator
from referencing import Registry, Resource
os.chdir(sys.argv[1])
res=[]; ok=True
schemas={}
for f in glob.glob("*.schema.json"):
    s=json.load(open(f)); Draft202012Validator.check_schema(s); schemas[f]=s
reg=Registry().with_resources([(s["$id"],Resource.from_contents(s)) for s in schemas.values()])
print("元校验通过:",len(schemas))
for m in json.load(open("examples/manifest.json")):
    v=Draft202012Validator(schemas[m["schema"]],registry=reg)
    errs=list(v.iter_errors(json.load(open("examples/"+m["file"]))))
    got="valid" if not errs else "invalid"
    flag= got==m["expect"]; ok&=flag
    print(("OK  " if flag else "FAIL"), m["file"], got, (errs[0].message[:80] if errs else ""))
print("ALL OK" if ok else "FAILURES")

sys.exit(0 if ok else 1)
