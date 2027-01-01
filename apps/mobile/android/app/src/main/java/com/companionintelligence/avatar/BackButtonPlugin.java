package com.companionintelligence.avatar;

import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// Back closes what is open on the page: a sheet, the gallery, the chat. The page says when something is
// (packages/core/src/utils/useBack.ts). While nothing is, the callback is off and Android leaves the app
// itself, so that Android 13 and later can show the home screen behind the gesture.
@CapacitorPlugin(name = "BackButton")
public class BackButtonPlugin extends Plugin {

    private final OnBackPressedCallback back = new OnBackPressedCallback(false) {
        @Override
        public void handleOnBackPressed() {
            notifyListeners("back", new JSObject());
        }
    };

    @Override
    public void load() {
        getActivity().getOnBackPressedDispatcher().addCallback(getActivity(), back);
    }

    @PluginMethod
    public void setOpen(PluginCall call) {
        boolean open = Boolean.TRUE.equals(call.getBoolean("open"));
        getActivity().runOnUiThread(() -> back.setEnabled(open));
        call.resolve();
    }

    // Capacitor calls this when a page starts to load, as each scene does. Nothing is open on it yet.
    @Override
    public void removeAllListeners() {
        super.removeAllListeners();
        back.setEnabled(false);
    }
}
