import sys, json

d = json.load(sys.stdin)
for a in d['data']['list']:
    for s in a.get('services', []):
        if s.get('serviceType') == 'A2MCP' and s.get('endpoint'):
            price = s.get('feeAmount', a.get('serviceMinPrice', '?'))
            print(f"#{a['agentId']} | {a['name']} | {price} USDT | {s['endpoint']} | {s['serviceName'][:60]}")
            break
