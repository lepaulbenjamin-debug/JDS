package fr.quizentreamis.app

import android.os.CancellationSignal
import android.util.Base64
import androidx.core.content.ContextCompat
import androidx.credentials.CredentialManager
import androidx.credentials.CredentialManagerCallback
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import java.security.SecureRandom

/**
 * Se connecter avec Google.
 *
 * Même contrat que `apple/CompteGooglePlugin.swift` : `signIn()` rend un jeton
 * SIGNÉ par Google et le nonce qu'il doit contenir ; le relais vérifie les deux
 * (`lib/comptes.js`).
 *
 * Le chemin, lui, diffère. Sur iPhone on passe par le navigateur ; sur Android
 * Google refuse par défaut le retour par schéma d'URL personnalisé et demande de
 * passer par le Gestionnaire d'identifiants du système.
 *
 * L'identifiant client à fournir est celui de type « Application WEB », même
 * pour Android : c'est lui qui devient l'audience du jeton, donc lui qu'il faut
 * ajouter à `QUIZROOM_GOOGLE_AUD`. Il est dans `res/values/google.xml`.
 */
@CapacitorPlugin(name = "CompteGoogle")
class CompteGooglePlugin : Plugin() {

    @PluginMethod
    fun signIn(call: PluginCall) {
        val octets = ByteArray(32).also { SecureRandom().nextBytes(it) }
        val nonce = Base64.encodeToString(
            octets, Base64.NO_WRAP or Base64.URL_SAFE or Base64.NO_PADDING
        )
        val option = GetSignInWithGoogleOption
            .Builder(context.getString(R.string.google_client_id))
            .setNonce(nonce)
            .build()

        CredentialManager.create(context).getCredentialAsync(
            activity,
            GetCredentialRequest.Builder().addCredentialOption(option).build(),
            CancellationSignal(),
            ContextCompat.getMainExecutor(context),
            object : CredentialManagerCallback<GetCredentialResponse, GetCredentialException> {
                override fun onResult(result: GetCredentialResponse) = rendre(call, result, nonce)

                override fun onError(e: GetCredentialException) = call.reject(
                    when (e) {
                        // L'écran reconnaît ce mot et n'affiche alors rien.
                        is GetCredentialCancellationException -> "Connexion annulée."
                        is NoCredentialException -> "Aucun compte Google sur ce téléphone."
                        else -> "Connexion Google impossible."
                    }
                )
            },
        )
    }

    private fun rendre(call: PluginCall, reponse: GetCredentialResponse, nonce: String) {
        val recu = reponse.credential
        if (recu !is CustomCredential ||
            recu.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
        ) {
            return call.reject("Google n’a pas rendu de jeton d’identité.")
        }
        val jeton = runCatching { GoogleIdTokenCredential.createFrom(recu.data).idToken }
            .getOrElse { return call.reject("Google n’a pas rendu de jeton d’identité.") }
        call.resolve(JSObject().put("idToken", jeton).put("nonce", nonce))
    }
}
