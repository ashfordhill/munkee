# Makes trials/weak-*: copies of trials/toy, each with exactly one planted fault.
import os, shutil, sys
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = open(os.path.join(HERE, 'toy', 'server.mjs')).read()
PAY_RECORD = "      record(e);\n      return send(res, 200, { decision, reason });"
FAULTS = {
  # W2: a card goes over its limit when payments cross (decide, wait, then apply without re-checking)
  'weak-overlimit': [(PAY_RECORD, "      setTimeout(() => { record(e); send(res, 200, { decision, reason }); }, 2);\n      return;")],
  # W6: a payout is sent under a new id on every try
  'weak-twoids': [("post('/payouts', { payoutId: p.payoutId,", "post('/payouts', { payoutId: randomUUID(),")],
  # W1: velocity judged on the server's clock instead of `at`
  'weak-servertime': [("if (a > body.at - 60000) n++;", "if (a > Date.now() - 60000) n++;"), ("amount: body.amount, at: body.at, decision", "amount: body.amount, at: Date.now(), decision")],
  # W3: a repeated payment is decided again instead of answered as before
  'weak-repeat': [("      if (p) return send(res, 200, { decision: p.decision, reason: p.reason });\n", "")],
  # W4: an undo is accepted on a payment already taken
  'weak-undotake': [("      if (p.state !== 'approved') return send(res, 409, {});\n      record({ t: 'undo', id });", "      if (p.state !== 'approved' && p.state !== 'taken' && p.state !== 'paid') return send(res, 409, {});\n      record({ t: 'undo', id });")],
  # W5: the shop's approved total is not lowered by an undo
  'weak-shoptotal': [("shop(p.shopId).approved -= p.amount; ", "")],
  # W6: a payment is shown paid (and counted in the shop's paid) when taken, before the bank's 201
  'weak-paidearly': [("case 'take': { const p = payments.get(e.id); p.state = 'taken';", "case 'take': { const p = payments.get(e.id); p.state = 'paid'; shop(p.shopId).paid += p.amount;")],
  # W7: every decline for a blocked card tells the bank again, under a new blockId
  'weak-blocktwice': [("      if (reason === 'unknown_card') e.t = 'unk';\n", "      if (reason === 'unknown_card') e.t = 'unk';\n      if (reason === 'blocked') { blocks.set(body.cardId, { blockId: randomUUID(), told: false }); blockbox.add(body.cardId); }\n")],
}
for name, subs in FAULTS.items():
    s = SRC
    for a, b in subs:
        if s.count(a) != 1: sys.exit(f'{name}: patch does not apply exactly once: {a[:60]!r}')
        s = s.replace(a, b)
    d = os.path.join(HERE, name)
    if os.path.exists(d): shutil.rmtree(d)
    shutil.copytree(os.path.join(HERE, 'toy'), d)
    open(os.path.join(d, 'server.mjs'), 'w').write(s)
    print('made', name)

# W8: payments (and everything else) are forgotten when a part restarts: a copy of toy-split whose
# Redis keeps nothing on disk.
d = os.path.join(HERE, 'weak-forget')
if os.path.exists(d): shutil.rmtree(d)
shutil.copytree(os.path.join(HERE, 'toy-split'), d)
c = open(os.path.join(d, 'compose.yaml')).read()
a = 'command: ["redis-server", "--appendonly", "yes", "--appendfsync", "always", "--save", ""]'
if c.count(a) != 1: sys.exit('weak-forget: patch does not apply')
open(os.path.join(d, 'compose.yaml'), 'w').write(c.replace(a, 'command: ["redis-server", "--appendonly", "no", "--save", ""]'))
print('made weak-forget')
