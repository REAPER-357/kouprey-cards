import java.io.*;
import java.nio.charset.StandardCharsets;
import koupreytest.KoupreyServer;

/** Runs the real LAN server outside Android, talking to the test over stdin/stdout. */
public class Harness {
    public static void main(String[] args) throws Exception {
        PrintStream out = new PrintStream(System.out, true, "UTF-8");
        KoupreyServer server = new KoupreyServer("4321", new KoupreyServer.Events() {
            public InputStream asset(String p) throws IOException { return new FileInputStream("www/" + p); }
            public void message(int id, String t) { out.println("msg\t" + id + "\t" + t); }
            public void closed(int id) { out.println("close\t" + id); }
        });
        out.println("port\t" + server.start(8357));
        BufferedReader in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        for (String line; (line = in.readLine()) != null; ) {
            String[] p = line.split("\t", 2);
            server.send(Integer.parseInt(p[0]), p[1]);
        }
        server.stop();
    }
}
