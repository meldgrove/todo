package io.github.meldgrove.todo

import android.view.View
import android.view.WindowInsets
import com.journeyapps.barcodescanner.CaptureActivity
import com.journeyapps.barcodescanner.DecoratedBarcodeView

/** The library's scanner, which has no way out of its own, with a close button. */
class ScanActivity : CaptureActivity() {
    override fun initializeContent(): DecoratedBarcodeView {
        setContentView(R.layout.scan)
        findViewById<View>(R.id.close).setOnClickListener { finish() }
        // The camera fills the screen, the button stays clear of bars and the camera hole.
        findViewById<View>(R.id.controls).setOnApplyWindowInsetsListener { view, insets ->
            val bars = insets.getInsetsIgnoringVisibility(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
        return findViewById(R.id.scanner)
    }
}
