# 브라우저용 실행 서버: python serve.py [포트] → http://localhost:8080
# 캐시를 끄기 때문에 git pull로 받은 최신 코드가 새로고침만 해도 바로 적용된다 (Ctrl+F5 필요 없음)
import http.server, os, sys

class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

os.chdir(os.path.dirname(os.path.abspath(__file__)))
port = int(os.environ.get('PORT') or (sys.argv[1] if len(sys.argv) > 1 else 8080))   # 포트가 사용 중이면 실행기가 준 PORT 사용
NoCache.extensions_map.update({'.js': 'text/javascript', '.webp': 'image/webp', '.glb': 'model/gltf-binary'})
print(f'붕어빵 마을: http://localhost:{port}')
http.server.ThreadingHTTPServer(('', port), NoCache).serve_forever()
