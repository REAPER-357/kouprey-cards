package __PACKAGE__;

import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.view.WindowManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

@CapacitorPlugin(name = "KoupreyHost")
public class KoupreyHostPlugin extends Plugin {
    private KoupreyServer server;

    @PluginMethod
    public void start(PluginCall call) {
        stopServer();
        server = new KoupreyServer(call.getString("code", "0000"), new KoupreyServer.Events() {
            public InputStream asset(String path) throws IOException { return getContext().getAssets().open("public/" + path); }
            public void message(int id, String text) {
                JSObject o = new JSObject();
                o.put("id", id);
                o.put("data", text);
                notifyListeners("msg", o);
            }
            public void closed(int id) {
                JSObject o = new JSObject();
                o.put("id", id);
                notifyListeners("close", o);
            }
        });
        try {
            int port = server.start(8357);
            JSArray urls = new JSArray();
            for (String ip : addresses()) urls.put("http://" + ip + ":" + port);
            keepAwake(true);
            JSObject result = new JSObject();
            result.put("urls", urls);
            call.resolve(result);
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void send(PluginCall call) {
        Integer id = call.getInt("id");
        String data = call.getString("data");
        if (server != null && id != null && data != null) server.send(id, data);
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        stopServer();
        keepAwake(false);
        call.resolve();
    }

    /** Saves a backup into Downloads (Android 10 and newer). */
    @PluginMethod
    public void saveFile(PluginCall call) {
        String name = call.getString("name", "kouprey-backup.json").replaceAll("[^A-Za-z0-9._-]", "_");
        String data = call.getString("data", "");
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) { call.reject("Needs Android 10 or newer"); return; }
        try {
            ContentValues v = new ContentValues();
            v.put(MediaStore.Downloads.DISPLAY_NAME, name);
            v.put(MediaStore.Downloads.MIME_TYPE, "application/json");
            v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            Uri uri = getContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            try (OutputStream out = getContext().getContentResolver().openOutputStream(uri)) {
                out.write(data.getBytes(StandardCharsets.UTF_8));
            }
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @Override
    protected void handleOnDestroy() { stopServer(); }

    private void stopServer() {
        if (server != null) { server.stop(); server = null; }
    }

    private void keepAwake(boolean on) {
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
    }

    /** Local addresses, Wi-Fi and hotspot first; mobile data is left out. */
    private static List<String> addresses() throws Exception {
        List<String> wifi = new ArrayList<>(), other = new ArrayList<>();
        for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
            if (!n.isUp() || n.isLoopback()) continue;
            for (InetAddress a : Collections.list(n.getInetAddresses())) {
                if (!(a instanceof Inet4Address) || !a.isSiteLocalAddress()) continue;
                String name = n.getName();
                if (name.startsWith("wlan") || name.startsWith("ap") || name.startsWith("swlan")) wifi.add(a.getHostAddress());
                else if (!name.startsWith("rmnet") && !name.startsWith("ccmni") && !name.startsWith("tun")) other.add(a.getHostAddress());
            }
        }
        wifi.addAll(other);
        return wifi;
    }
}
