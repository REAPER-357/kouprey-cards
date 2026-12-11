package __PACKAGE__;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;

/** Tiny LAN server: serves the game files and relays WebSocket text messages. Plain Java, no Android code. */
public class KoupreyServer {
    public interface Events {
        InputStream asset(String path) throws IOException;
        void message(int id, String text);
        void closed(int id);
    }

    private static final int MAX_PEERS = 12, MAX_MESSAGE = 16 * 1024, MAX_CONNECTIONS = 48;
    private final Events events;
    private final String code;
    private final Map<Integer, Peer> peers = new ConcurrentHashMap<>();
    private final Set<Socket> sockets = ConcurrentHashMap.newKeySet();
    private ServerSocket server;
    private int nextId = 1;

    private static final class Peer {
        final Socket socket;
        final OutputStream out;
        final ExecutorService writer = Executors.newSingleThreadExecutor();
        Peer(Socket s) throws IOException { socket = s; out = s.getOutputStream(); }
    }

    public KoupreyServer(String code, Events events) { this.code = code; this.events = events; }

    public int start(int preferred) throws IOException {
        try { server = new ServerSocket(preferred); } catch (IOException busy) { server = new ServerSocket(0); }
        Thread t = new Thread(() -> {
            while (!server.isClosed()) {
                try {
                    Socket s = server.accept();
                    if (sockets.size() >= MAX_CONNECTIONS) { s.close(); continue; }
                    sockets.add(s);
                    new Thread(() -> handle(s)).start();
                } catch (IOException e) { /* closed */ }
            }
        });
        t.setDaemon(true);
        t.start();
        return server.getLocalPort();
    }

    public void stop() {
        try { server.close(); } catch (Exception ignored) { }
        for (Socket s : sockets) try { s.close(); } catch (IOException ignored) { }
        for (Peer p : peers.values()) p.writer.shutdown();
        peers.clear();
    }

    public void send(int id, String text) {
        Peer p = peers.get(id);
        if (p == null) return;
        try {
            p.writer.execute(() -> {
                try { frame(p.out, 1, text.getBytes(StandardCharsets.UTF_8)); }
                catch (IOException e) { try { p.socket.close(); } catch (IOException ignored) { } }
            });
        } catch (RejectedExecutionException ignored) { }
    }

    private static String line(InputStream in) throws IOException {
        StringBuilder b = new StringBuilder();
        int c;
        while ((c = in.read()) != -1 && c != '\n') {
            if (c != '\r') b.append((char) c);
            if (b.length() > 4096) throw new IOException("header too long");
        }
        return b.toString();
    }

    private void handle(Socket s) {
        try {
            s.setSoTimeout(10000);
            InputStream in = new BufferedInputStream(s.getInputStream());
            String[] request = line(in).split(" ");
            Map<String, String> headers = new HashMap<>();
            for (String h; !(h = line(in)).isEmpty(); ) {
                int i = h.indexOf(':');
                if (i > 0 && headers.size() < 64) headers.put(h.substring(0, i).trim().toLowerCase(Locale.ROOT), h.substring(i + 1).trim());
            }
            if (request.length < 2 || !request[0].equals("GET")) return;
            String target = request[1];
            int q = target.indexOf('?');
            String path = q < 0 ? target : target.substring(0, q);
            String query = q < 0 ? "" : target.substring(q + 1);
            if (path.equals("/ws")) webSocket(s, in, headers, query);
            else file(s.getOutputStream(), path);
        } catch (Exception ignored) {
        } finally {
            sockets.remove(s);
            try { s.close(); } catch (IOException ignored) { }
        }
    }

    private void file(OutputStream out, String path) throws IOException {
        if (path.equals("/")) path = "/index.html";
        if (!path.matches("/[A-Za-z0-9_\\-./]+") || path.contains("..")) { status(out, "404 Not Found"); return; }
        try (InputStream in = events.asset(path.substring(1))) {
            ByteArrayOutputStream body = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            for (int n; (n = in.read(buf)) > 0; ) body.write(buf, 0, n);
            String type = path.endsWith(".html") ? "text/html; charset=utf-8" : path.endsWith(".js") ? "text/javascript"
                : path.endsWith(".css") ? "text/css" : path.endsWith(".png") ? "image/png"
                : path.endsWith(".woff2") ? "font/woff2" : path.endsWith(".json") ? "application/json" : "application/octet-stream";
            out.write(("HTTP/1.1 200 OK\r\nContent-Type: " + type + "\r\nContent-Length: " + body.size()
                + "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            body.writeTo(out);
            out.flush();
        } catch (FileNotFoundException e) { status(out, "404 Not Found"); }
    }

    private static void status(OutputStream out, String s) throws IOException {
        out.write(("HTTP/1.1 " + s + "\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
        out.flush();
    }

    private void webSocket(Socket s, InputStream in, Map<String, String> headers, String query) throws Exception {
        String key = headers.get("sec-websocket-key"), origin = headers.get("origin"), host = headers.get("host");
        // Only pages served by this host, with the room code from the QR link, may connect.
        if (key == null || !query.equals("code=" + code) || (origin != null && !origin.equals("http://" + host))) {
            status(s.getOutputStream(), "403 Forbidden");
            return;
        }
        MessageDigest sha = MessageDigest.getInstance("SHA-1");
        String accept = base64(sha.digest((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").getBytes(StandardCharsets.US_ASCII)));
        Peer peer = new Peer(s);
        peer.out.write(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
        peer.out.flush();
        final int id;
        synchronized (this) {
            if (peers.size() >= MAX_PEERS) return;
            id = nextId++;
            peers.put(id, peer);
        }
        s.setSoTimeout(0);
        s.setKeepAlive(true);
        try {
            DataInputStream data = new DataInputStream(in);
            ByteArrayOutputStream message = new ByteArrayOutputStream();
            while (true) {
                int b0 = data.readUnsignedByte(), b1 = data.readUnsignedByte();
                long len = b1 & 127;
                if (len == 126) len = data.readUnsignedShort(); else if (len == 127) len = data.readLong();
                if ((b1 & 128) == 0 || len < 0 || len + message.size() > MAX_MESSAGE) break;
                byte[] mask = new byte[4], payload = new byte[(int) len];
                data.readFully(mask);
                data.readFully(payload);
                for (int i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
                int op = b0 & 15;
                if (op == 8) break;
                if (op == 9) { peer.writer.execute(() -> { try { frame(peer.out, 10, payload); } catch (IOException ignored) { } }); continue; }
                if (op != 0 && op != 1) continue;
                message.write(payload);
                if ((b0 & 128) != 0) {
                    events.message(id, new String(message.toByteArray(), StandardCharsets.UTF_8));
                    message.reset();
                }
            }
        } finally {
            peers.remove(id);
            peer.writer.shutdown();
            events.closed(id);
        }
    }

    private static synchronized void frame(OutputStream out, int op, byte[] p) throws IOException {
        ByteArrayOutputStream f = new ByteArrayOutputStream(p.length + 10);
        f.write(128 | op);
        if (p.length < 126) f.write(p.length);
        else if (p.length < 65536) { f.write(126); f.write(p.length >> 8); f.write(p.length & 255); }
        else { f.write(127); for (int i = 7; i >= 0; i--) f.write((int) (((long) p.length >> (8 * i)) & 255)); }
        f.write(p);
        out.write(f.toByteArray());
        out.flush();
    }

    // Written out so it works on every Android version this app supports.
    private static String base64(byte[] d) {
        String abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < d.length; i += 3) {
            int n = (d[i] & 255) << 16 | (i + 1 < d.length ? (d[i + 1] & 255) << 8 : 0) | (i + 2 < d.length ? d[i + 2] & 255 : 0);
            b.append(abc.charAt(n >> 18 & 63)).append(abc.charAt(n >> 12 & 63))
             .append(i + 1 < d.length ? abc.charAt(n >> 6 & 63) : '=').append(i + 2 < d.length ? abc.charAt(n & 63) : '=');
        }
        return b.toString();
    }
}
