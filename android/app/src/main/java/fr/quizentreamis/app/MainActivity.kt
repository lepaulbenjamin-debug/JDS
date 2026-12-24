package fr.quizentreamis.app

import android.media.AudioManager
import android.os.Bundle
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        // Un plugin local se déclare ici, et AVANT `super.onCreate`. Oublié, il
        // manque en silence : la boutique se croit sur le web.
        registerPlugin(AchatsPlugin::class.java)
        // Pas d'identifiant client, pas de plugin, donc pas de bouton Google :
        // un bouton qui ne fait rien vaut moins que pas de bouton du tout.
        if (getString(R.string.google_client_id).isNotBlank()) {
            registerPlugin(CompteGooglePlugin::class.java)
        }

        installSplashScreen()
        super.onCreate(savedInstanceState)

        // Entre deux phrases de l'animateur, les boutons de volume régleraient
        // sinon la sonnerie, et pas la voix.
        volumeControlStream = AudioManager.STREAM_MUSIC

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = reculer()
        })
    }

    /**
     * Appli quittée, page endormie : sans cela l'animateur continue de parler et
     * la partie d'avancer dans la poche. L'iPhone le fait de lui-même.
     *
     * Dans `onStop` et non `onPause` : la feuille de paiement de Google passe
     * devant l'appli sans la quitter, et la page doit alors rester éveillée.
     */
    override fun onStop() {
        super.onStop()
        bridge?.webView?.run { muet(true); onPause(); pauseTimers() }
    }

    override fun onStart() {
        bridge?.webView?.run { resumeTimers(); onResume(); muet(false) }
        super.onStart()
    }

    /** Endormir la page n'arrête pas la phrase en cours : on coupe aussi le son. */
    private fun WebView.muet(oui: Boolean) {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.MUTE_AUDIO)) {
            WebViewCompat.setAudioMuted(this, oui)
        }
    }

    /**
     * Le bouton retour d'Android fait ce que fait la flèche de l'écran, avec la
     * même confirmation en pleine partie. À l'accueil, il range l'appli sans la
     * fermer.
     */
    private fun reculer() {
        val script = """
            (() => {
              const boite = document.querySelector('dialog[open]');
              if (boite) { boite.close(); return true; }
              const fleche = document.getElementById('btn-back');
              if (!fleche || fleche.hidden) return false;
              fleche.click();
              return true;
            })()
        """.trimIndent()
        bridge.webView.evaluateJavascript(script) { fait ->
            if (fait != "true") moveTaskToBack(true)
        }
    }
}
