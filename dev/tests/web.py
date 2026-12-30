# A web server like the real one (gzip, "not changed" answers) that counts what it sends. Its folder can be swapped, as a pull does.
import http.server,threading,os,gzip,hashlib,re,time
class Web:
    def __init__(s,port,folder): s.folder=folder;s.sent={};s.port=port;s.break_=None;s.down=False;s.slow=0;s.start()
    def start(s):
        W=s;zips={}
        class H(http.server.BaseHTTPRequestHandler):
            protocol_version='HTTP/1.1'
            def log_message(h,*a): pass
            def do_GET(h):
                if W.down: h.close_connection=True;return # no internet, also not over a line that is still open
                p=h.path.split('?')[0]
                if not p.startswith('/point-and-read/'): h.send_response(404);h.send_header('Content-Length','0');h.end_headers();return
                p=p[len('/point-and-read/'):] or 'index.html';f=os.path.join(W.folder,p)
                how=W.break_ and W.break_(p)
                if how=='503' or not os.path.isfile(f): h.send_response(503 if how else 404);h.send_header('Content-Length','0');h.end_headers();return
                b=open(f,'rb').read()
                if how=='other': b=b[:-3]+b'\n\n\n'
                tag='"'+hashlib.md5(b).hexdigest()+'"';t={'html':'text/html; charset=utf-8','js':'text/javascript','mjs':'text/javascript','wasm':'application/wasm','json':'application/json','png':'image/png','jpg':'image/jpeg','webmanifest':'application/manifest+json'}.get(p.split('.')[-1],'application/octet-stream')
                if h.headers.get('If-None-Match')==tag: h.send_response(304);h.send_header('ETag',tag);h.end_headers();W.sent[p]=W.sent.get(p,0)+200;return
                z=t.startswith('text') or 'json' in t
                if z: b=zips.setdefault(tag,gzip.compress(b,6))
                h.send_response(200);h.send_header('Content-Type',t);h.send_header('ETag',tag)
                if z: h.send_header('Content-Encoding','gzip')
                h.send_header('Content-Length',str(len(b)));h.end_headers()
                if how=='cut': b=b[:len(b)//2]
                try: h.wfile.write(b)
                except OSError: return
                W.sent[p]=W.sent.get(p,0)+len(b)
                if how=='cut': h.wfile.flush();h.connection.shutdown(2)
        http.server.ThreadingHTTPServer.allow_reuse_address=True
        s.srv=http.server.ThreadingHTTPServer(('127.0.0.1',s.port),H);s.srv.daemon_threads=True;threading.Thread(target=s.srv.serve_forever,daemon=True).start()
    def stop(s): s.srv.shutdown();s.srv.server_close()
    def take(s): r=dict(sorted(s.sent.items(),key=lambda x:-x[1]));s.sent={};return r
