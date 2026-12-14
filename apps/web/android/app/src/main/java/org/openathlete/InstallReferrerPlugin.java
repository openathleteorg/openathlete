package org.openathlete;

import com.android.installreferrer.api.InstallReferrerClient;
import com.android.installreferrer.api.InstallReferrerStateListener;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The referrer of the Play Store link that led to the install, asked of the
 * Play Store app on the device. Nothing leaves the phone here: the web layer
 * sends it with the signup to the server the user chose
 * (readInstallAttribution in src/utils/signup-attribution.ts).
 */
@CapacitorPlugin(name = "InstallReferrer")
public class InstallReferrerPlugin extends Plugin {

  @PluginMethod
  public void get(PluginCall call) {
    InstallReferrerClient client = InstallReferrerClient.newBuilder(getContext()).build();
    try {
      client.startConnection(
        new InstallReferrerStateListener() {
          @Override
          public void onInstallReferrerSetupFinished(int responseCode) {
            try {
              if (responseCode != InstallReferrerClient.InstallReferrerResponse.OK) {
                call.reject("Install referrer unavailable: " + responseCode);
                return;
              }
              JSObject result = new JSObject();
              result.put("referrer", client.getInstallReferrer().getInstallReferrer());
              call.resolve(result);
            } catch (Exception e) {
              call.reject("Install referrer unavailable", e);
            } finally {
              client.endConnection();
            }
          }

          @Override
          public void onInstallReferrerServiceDisconnected() {}
        }
      );
    } catch (Exception e) {
      // Devices without the Play Store, or with one that refuses the binding
      call.reject("Install referrer unavailable", e);
    }
  }
}
