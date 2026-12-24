package fr.quizentreamis.app

import android.os.Handler
import android.os.Looper
import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingClient.BillingResponseCode
import com.android.billingclient.api.BillingClient.ProductType
import com.android.billingclient.api.BillingClientStateListener
import com.android.billingclient.api.BillingFlowParams
import com.android.billingclient.api.BillingResult
import com.android.billingclient.api.PendingPurchasesParams
import com.android.billingclient.api.ProductDetails
import com.android.billingclient.api.Purchase
import com.android.billingclient.api.QueryProductDetailsParams
import com.android.billingclient.api.QueryPurchasesParams
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.util.concurrent.atomic.AtomicReference

/**
 * Le pont vers la caisse de Google Play.
 *
 * Le jumeau de `apple/AchatsPlugin.swift` : même nom, même contrat (décrit dans
 * `web/quiz/js/achats.js`). Il encaisse et ne décide rien. Ce qu'il rend n'est
 * pas « l'achat a réussi », un booléen qu'un appareil modifié dirait aussi bien,
 * mais le jeton de Google, que le relais fait vérifier (`lib/google.js`).
 *
 * Il n'accuse pas réception lui-même : c'est le relais qui le fait, une fois le
 * pack inscrit. Sinon une panne entre les deux donnerait un achat encaissé pour
 * de bon et un pack jamais ouvert.
 */
@CapacitorPlugin(name = "Achats")
class AchatsPlugin : Plugin() {

    private class Demande(val appel: PluginCall, val produit: String)

    private lateinit var caisse: BillingClient

    /** L'achat en cours. Un seul à la fois, et répondu une seule fois. */
    private val enCours = AtomicReference<Demande?>(null)

    private val principal = Handler(Looper.getMainLooper())
    private val enAttente = mutableListOf<(Int) -> Unit>()
    private val tropTard = Runnable {
        // Sans cette fermeture, l'essai suivant trouverait une connexion à
        // moitié ouverte et serait refusé.
        caisse.endConnection()
        caisse = nouvelleCaisse()
        servir(BillingResponseCode.SERVICE_UNAVAILABLE)
    }

    override fun load() {
        caisse = nouvelleCaisse()
    }

    private fun nouvelleCaisse(): BillingClient =
        BillingClient.newBuilder(context)
            .setListener { resultat, achats -> achatRendu(resultat, achats) }
            .enablePendingPurchases(
                PendingPurchasesParams.newBuilder().enableOneTimeProducts().build()
            )
            .enableAutoServiceReconnection()
            .build()

    override fun handleOnDestroy() {
        principal.removeCallbacks(tropTard)
        caisse.endConnection()
        super.handleOnDestroy()
    }

    // --- Le catalogue ---

    /** Les prix tels que Google Play les affiche : bonne devise, bon format. */
    @PluginMethod
    fun getProducts(call: PluginCall) {
        val identifiants = call.getArray("productIds")?.toList<String>().orEmpty()
        if (identifiants.isEmpty()) return call.reject("Aucun identifiant de produit.")

        avecLaCaisse(call) {
            lireLesProduits(call, identifiants) { produits ->
                val liste = JSArray()
                for (produit in produits) {
                    val offre = offreDe(produit) ?: continue
                    liste.put(
                        JSObject()
                            .put("id", produit.productId)
                            .put("price", offre.formattedPrice)
                            .put("title", produit.name)
                            .put("description", produit.description)
                    )
                }
                call.resolve(JSObject().put("products", liste))
            }
        }
    }

    // --- L'achat ---

    @PluginMethod
    fun purchase(call: PluginCall) {
        val identifiant = call.getString("productId")
            ?: return call.reject("Produit non précisé.")
        if (!enCours.compareAndSet(null, Demande(call, identifiant))) {
            return call.reject("Un achat est déjà en cours.")
        }

        avecLaCaisse(call, siEchec = { enCours.set(null) }) {
            lireLesProduits(call, listOf(identifiant), siEchec = { enCours.set(null) }) { produits ->
                val produit = produits.firstOrNull()
                val offre = produit?.let(::offreDe)
                if (produit == null || offre == null) {
                    enCours.set(null)
                    call.reject("Produit introuvable dans Google Play.")
                } else {
                    ouvrirLaFeuille(produit, offre)
                }
            }
        }
    }

    private fun ouvrirLaFeuille(
        produit: ProductDetails,
        offre: ProductDetails.OneTimePurchaseOfferDetails,
    ) {
        val article = BillingFlowParams.ProductDetailsParams.newBuilder()
            .setProductDetails(produit)
            .apply { offre.offerToken?.takeIf { it.isNotEmpty() }?.let(::setOfferToken) }
            .build()
        val parametres = BillingFlowParams.newBuilder()
            .setProductDetailsParamsList(listOf(article))
            .build()
        activity.runOnUiThread {
            val resultat = caisse.launchBillingFlow(activity, parametres)
            // En cas d'échec immédiat, la feuille ne s'ouvre pas et l'écouteur
            // peut ne jamais être appelé : sans ceci, le bouton resterait grisé.
            if (resultat.responseCode != BillingResponseCode.OK) achatRendu(resultat, null)
        }
    }

    /**
     * Ce que rend la feuille de paiement.
     *
     * Appelé aussi sans demande en cours, quand un achat en attente se débloque
     * pendant que l'appli est ouverte. On ne répond alors à personne :
     * `unacknowledgedPurchases` le reprendra.
     */
    private fun achatRendu(resultat: BillingResult, achats: List<Purchase>?) {
        when (resultat.responseCode) {
            BillingResponseCode.OK -> {
                val produit = enCours.get()?.produit ?: return
                val achat = achats?.firstOrNull { produit in it.produits } ?: return
                val demande = enCours.getAndSet(null) ?: return
                rendreLAchat(demande, achat)
            }

            BillingResponseCode.USER_CANCELED ->
                enCours.getAndSet(null)?.appel?.resolve(JSObject().put("cancelled", true))

            // Déjà payé, mais pas encore ouvert ici : autre téléphone, ou relais
            // injoignable la dernière fois. On rend l'achat existant.
            BillingResponseCode.ITEM_ALREADY_OWNED -> {
                val demande = enCours.getAndSet(null) ?: return
                lireLesAchats(demande.appel) { possedes ->
                    val achat = possedes.firstOrNull { demande.produit in it.produits }
                    if (achat == null) demande.appel.reject("Achat déjà fait, mais introuvable.")
                    else rendreLAchat(demande, achat)
                }
            }

            else -> enCours.getAndSet(null)?.appel?.reject(messageDe(resultat.responseCode))
        }
    }

    private fun rendreLAchat(demande: Demande, achat: Purchase) {
        when (achat.purchaseState) {
            Purchase.PurchaseState.PURCHASED ->
                demande.appel.resolve(
                    JSObject().put("transaction", jetonDe(demande.produit, achat))
                )
            // Paiement différé ou accord d'un parent : rien n'est encore payé.
            Purchase.PurchaseState.PENDING ->
                demande.appel.resolve(JSObject().put("pending", true))
            else -> demande.appel.reject("Résultat d’achat inattendu.")
        }
    }

    // --- La restauration ---

    /** Tout ce que ce compte Google possède, y compris acheté ailleurs. */
    @PluginMethod
    fun restorePurchases(call: PluginCall) = rendreLesAchats(call) { true }

    /** Les achats payés que le relais n'a pas encore confirmés. */
    @PluginMethod
    fun unacknowledgedPurchases(call: PluginCall) = rendreLesAchats(call) { !it.isAcknowledged }

    private fun rendreLesAchats(call: PluginCall, garder: (Purchase) -> Boolean) {
        avecLaCaisse(call) {
            lireLesAchats(call) { achats ->
                val jetons = JSArray()
                achats
                    .filter { it.purchaseState == Purchase.PurchaseState.PURCHASED && garder(it) }
                    .forEach { achat -> achat.produits.forEach { jetons.put(jetonDe(it, achat)) } }
                call.resolve(JSObject().put("transactions", jetons))
            }
        }
    }

    // --- Les outils ---

    private val Purchase.produits: List<String> get() = products

    /** « produit:jeton », la forme que lit `decouperAchat` dans `lib/google.js`. */
    private fun jetonDe(produit: String, achat: Purchase) = "$produit:${achat.purchaseToken}"

    private fun offreDe(produit: ProductDetails) =
        produit.oneTimePurchaseOfferDetailsList?.firstOrNull()
            ?: produit.oneTimePurchaseOfferDetails

    /**
     * Fait la suite une fois la caisse ouverte.
     *
     * Une seule connexion à la fois, que tout le monde attend : au lancement, la
     * reprise des achats et l'affichage des prix arrivent ensemble, et ouvrir
     * deux fois est une erreur pour Google. Et jamais plus de [DELAI_MS] : Google
     * Play peut ne pas répondre du tout, et la page des packs attendrait avec
     * lui. Tout se passe sur le fil principal, donc sans verrou.
     */
    private fun avecLaCaisse(call: PluginCall, siEchec: () -> Unit = {}, suite: () -> Unit) {
        principal.post {
            if (caisse.isReady) return@post suite()
            enAttente += { code ->
                if (code == BillingResponseCode.OK) {
                    suite()
                } else {
                    siEchec()
                    call.reject(messageDe(code))
                }
            }
            if (enAttente.size > 1) return@post
            principal.postDelayed(tropTard, DELAI_MS)
            caisse.startConnection(object : BillingClientStateListener {
                override fun onBillingSetupFinished(resultat: BillingResult) {
                    principal.post { servir(resultat.responseCode) }
                }

                override fun onBillingServiceDisconnected() = Unit   // reconnexion automatique
            })
        }
    }

    private fun servir(code: Int) {
        principal.removeCallbacks(tropTard)
        val servis = enAttente.toList()
        enAttente.clear()
        servis.forEach { it(code) }
    }

    private fun lireLesProduits(
        call: PluginCall,
        identifiants: List<String>,
        siEchec: () -> Unit = {},
        suite: (List<ProductDetails>) -> Unit,
    ) {
        val demandes = identifiants.map {
            QueryProductDetailsParams.Product.newBuilder()
                .setProductId(it)
                .setProductType(ProductType.INAPP)
                .build()
        }
        caisse.queryProductDetailsAsync(
            QueryProductDetailsParams.newBuilder().setProductList(demandes).build()
        ) { resultat, lus ->
            if (resultat.responseCode == BillingResponseCode.OK) {
                suite(lus.productDetailsList)
            } else {
                siEchec()
                call.reject(messageDe(resultat.responseCode))
            }
        }
    }

    private fun lireLesAchats(call: PluginCall, suite: (List<Purchase>) -> Unit) {
        caisse.queryPurchasesAsync(
            QueryPurchasesParams.newBuilder().setProductType(ProductType.INAPP).build()
        ) { resultat, achats ->
            if (resultat.responseCode == BillingResponseCode.OK) suite(achats)
            else call.reject(messageDe(resultat.responseCode))
        }
    }

    private fun messageDe(code: Int) = when (code) {
        BillingResponseCode.BILLING_UNAVAILABLE ->
            "Les achats Google Play ne sont pas disponibles sur ce téléphone."
        BillingResponseCode.SERVICE_UNAVAILABLE,
        BillingResponseCode.SERVICE_DISCONNECTED,
        BillingResponseCode.NETWORK_ERROR ->
            "Google Play ne répond pas. Vérifie ta connexion."
        BillingResponseCode.ITEM_UNAVAILABLE ->
            "Ce pack n’est pas en vente dans ton pays."
        else -> "Achat impossible (code $code)."
    }

    private companion object {
        const val DELAI_MS = 5_000L
    }
}
