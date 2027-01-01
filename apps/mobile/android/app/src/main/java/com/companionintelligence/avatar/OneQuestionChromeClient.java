package com.companionintelligence.avatar;

import android.Manifest;
import android.content.pm.PackageManager;
import android.webkit.PermissionRequest;
import android.webkit.WebView;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.WebViewListener;

final class OneQuestionChromeClient extends BridgeWebChromeClient {
    private final Bridge bridge;
    private final MicrophoneRequests<PermissionRequest> requests;
    private final ActivityResultLauncher<String> microphone;

    OneQuestionChromeClient(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
        requests = new MicrophoneRequests<>(this::ask, this::answer);
        // Keep permission results separate from Capacitor's camera/file chooser callbacks.
        microphone = bridge.registerForActivityResult(new ActivityResultContracts.RequestPermission(), requests::result);
        bridge.addWebViewListener(new WebViewListener() {
            @Override
            public void onPageStarted(WebView view) {
                requests.navigated();
            }
        });
    }

    private boolean allowed(PermissionRequest request) {
        return !bridge.getActivity().isFinishing() && !bridge.getActivity().isDestroyed() &&
            request.getOrigin() != null && MicrophoneRequests.permits(
                request.getOrigin().toString(), bridge.getWebView().getUrl(), request.getResources());
    }

    @Override
    public void onPermissionRequest(PermissionRequest request) {
        if (allowed(request)) requests.add(request);
        else request.deny();
    }

    @Override
    public void onPermissionRequestCanceled(PermissionRequest request) {
        requests.cancel(request);
    }

    private void ask() {
        try {
            microphone.launch(Manifest.permission.RECORD_AUDIO);
        } catch (IllegalStateException | SecurityException unavailable) {
            requests.result(false);
        }
    }

    private void answer(PermissionRequest request, boolean approved) {
        if (approved && allowed(request) &&
            bridge.getContext().checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            request.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
        } else {
            request.deny();
        }
    }
}
