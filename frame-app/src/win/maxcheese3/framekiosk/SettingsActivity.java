package win.maxcheese3.framekiosk;

import android.app.Activity;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

public class SettingsActivity extends Activity {

    private static final int PAPER = 0xFFF6F0E4;
    private static final int CARD = 0xFFFFFDF8;
    private static final int TEXT = 0xFF2A2118;
    private static final int MUTED = 0xFF7A6A58;
    private static final int ACCENT = 0xFFB3542C;
    private static final int LINE = 0xFFE0D4C2;

    private SharedPreferences prefs;
    private EditText urlInput;
    private SeekBar intervalBar;
    private SeekBar brightnessBar;
    private SeekBar kbSpeedBar;
    private TextView intervalValue;
    private TextView brightnessValue;
    private TextView kbSpeedValue;
    private TextView preview;
    private Switch shuffleSwitch;
    private Switch kenBurnsSwitch;
    private Switch clockSwitch;
    private Switch keepOnSwitch;
    private Switch captionsSwitch;
    private Switch titleSwitch;
    private Switch nightDimSwitch;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        hideSystemUi();
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        prefs = getSharedPreferences(MainActivity.PREFS, MODE_PRIVATE);
        setContentView(buildUi());
        loadSettings();
        wireListeners();

        View root = findViewById(android.R.id.content);
        root.setFocusableInTouchMode(true);
        root.requestFocus();
    }

    private View buildUi() {
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(PAPER);
        scroll.setFillViewport(true);

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(dp(48), dp(24), dp(48), dp(20));
        scroll.addView(content, new ScrollView.LayoutParams(
                ScrollView.LayoutParams.MATCH_PARENT, ScrollView.LayoutParams.WRAP_CONTENT));

        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);

        TextView title = text("Frame settings", 32, TEXT, true);
        title.setTypeface(Typeface.create("serif", Typeface.BOLD));
        header.addView(title, new LinearLayout.LayoutParams(
                0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        Button quickSave = primaryButton("Save");
        quickSave.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                saveSettings();
            }
        });
        header.addView(quickSave, buttonLp(16));
        content.addView(header);

        TextView subtitle = text("Slideshow and display options for this frame.", 15, MUTED, false);
        LinearLayout.LayoutParams subtitleLp = wrap();
        subtitleLp.topMargin = dp(4);
        content.addView(subtitle, subtitleLp);

        View line = new View(this);
        line.setBackgroundColor(LINE);
        LinearLayout.LayoutParams lineLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(1));
        lineLp.topMargin = dp(14);
        lineLp.bottomMargin = dp(16);
        content.addView(line, lineLp);

        LinearLayout columns = new LinearLayout(this);
        columns.setOrientation(LinearLayout.HORIZONTAL);

        LinearLayout left = card();
        columns.addView(left, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        View gap = new View(this);
        columns.addView(gap, new LinearLayout.LayoutParams(dp(28), 1));

        LinearLayout right = card();
        columns.addView(right, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        content.addView(columns, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        addSection(left, "Slideshow");

        left.addView(text("Slideshow URL", 16, TEXT, true), wrap());

        urlInput = new EditText(this);
        urlInput.setTextSize(17);
        urlInput.setTextColor(TEXT);
        urlInput.setHintTextColor(0xFFA89884);
        urlInput.setHint(MainActivity.DEFAULT_URL);
        urlInput.setSingleLine(true);
        urlInput.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        urlInput.setImeOptions(EditorInfo.IME_ACTION_DONE);
        urlInput.setPadding(dp(12), dp(10), dp(12), dp(10));
        urlInput.setBackground(rounded(0xFFFFFFFF, LINE, 10));
        LinearLayout.LayoutParams urlLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        urlLp.topMargin = dp(6);
        left.addView(urlInput, urlLp);

        TextView urlHint = text("Include http:// and the port, e.g. " + MainActivity.DEFAULT_URL, 12, MUTED, false);
        urlHint.setPadding(0, dp(4), 0, 0);
        left.addView(urlHint);

        TextView previewLabel = text("Loads", 12, MUTED, true);
        LinearLayout.LayoutParams previewLabelLp = wrap();
        previewLabelLp.topMargin = dp(10);
        left.addView(previewLabel, previewLabelLp);

        preview = text("", 12, MUTED, false);
        preview.setTypeface(Typeface.MONOSPACE);
        preview.setPadding(0, dp(2), 0, 0);
        left.addView(preview, wrap());

        LinearLayout intervalRow = new LinearLayout(this);
        intervalRow.setOrientation(LinearLayout.HORIZONTAL);
        intervalRow.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams intervalRowLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        intervalRowLp.topMargin = dp(14);
        left.addView(intervalRow, intervalRowLp);

        intervalRow.addView(text("Seconds per photo", 16, TEXT, false),
                new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        intervalValue = text("15s", 16, ACCENT, true);
        intervalRow.addView(intervalValue);

        intervalBar = new SeekBar(this);
        intervalBar.setMax(596);
        tintSeekBar(intervalBar);
        left.addView(intervalBar, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        shuffleSwitch = addSwitch(left, "Shuffle photos");
        kenBurnsSwitch = addSwitch(left, "Ken Burns motion");

        LinearLayout speedRow = new LinearLayout(this);
        speedRow.setOrientation(LinearLayout.HORIZONTAL);
        speedRow.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams speedRowLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        speedRowLp.topMargin = dp(10);
        left.addView(speedRow, speedRowLp);

        speedRow.addView(text("Movement speed", 16, TEXT, false),
                new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        kbSpeedValue = text("1.0\u00d7", 16, ACCENT, true);
        speedRow.addView(kbSpeedValue);

        kbSpeedBar = new SeekBar(this);
        kbSpeedBar.setMax(25);
        tintSeekBar(kbSpeedBar);
        left.addView(kbSpeedBar, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        TextView speedHint = text("Applies while Ken Burns is on. Lower is gentler, higher moves faster.", 12, MUTED, false);
        speedHint.setPadding(0, dp(2), 0, dp(6));
        left.addView(speedHint);

        addSection(right, "Display");

        LinearLayout brightnessRow = new LinearLayout(this);
        brightnessRow.setOrientation(LinearLayout.HORIZONTAL);
        brightnessRow.setGravity(Gravity.CENTER_VERTICAL);
        right.addView(brightnessRow, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        brightnessRow.addView(text("Brightness", 16, TEXT, false),
                new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        brightnessValue = text("System", 16, ACCENT, true);
        brightnessRow.addView(brightnessValue);

        brightnessBar = new SeekBar(this);
        brightnessBar.setMax(100);
        tintSeekBar(brightnessBar);
        right.addView(brightnessBar, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        TextView brightnessHint = text("0 = follow the frame's built-in brightness", 12, MUTED, false);
        brightnessHint.setPadding(0, dp(2), 0, dp(6));
        right.addView(brightnessHint);

        keepOnSwitch = addSwitch(right, "Keep screen on");
        clockSwitch = addSwitch(right, "Clock and date");
        captionsSwitch = addSwitch(right, "Likes & comments");
        titleSwitch = addSwitch(right, "Photo titles");
        nightDimSwitch = addSwitch(right, "Dim at night");

        TextView nightHint = text("Night dim runs 10pm\u20137am.", 12, MUTED, false);
        nightHint.setPadding(0, dp(2), 0, dp(4));
        right.addView(nightHint);

        View divider = new View(this);
        divider.setBackgroundColor(LINE);
        LinearLayout.LayoutParams dividerLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(1));
        dividerLp.topMargin = dp(16);
        dividerLp.bottomMargin = dp(12);
        right.addView(divider, dividerLp);

        TextView info = text("Settings are stored on the frame. The slideshow reloads as soon as you save.", 13, MUTED, false);
        info.setLineSpacing(dp(2), 1f);
        right.addView(info, wrap());

        LinearLayout actions = new LinearLayout(this);
        actions.setOrientation(LinearLayout.HORIZONTAL);
        actions.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams actionsLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        actionsLp.topMargin = dp(18);
        content.addView(actions, actionsLp);

        Button reset = secondaryButton("Reset defaults");
        reset.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                resetSettings();
            }
        });
        actions.addView(reset, buttonLp(0));

        View spacer = new View(this);
        actions.addView(spacer, new LinearLayout.LayoutParams(0, 1, 1f));

        Button cancel = secondaryButton("Cancel");
        cancel.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                finish();
            }
        });
        actions.addView(cancel, buttonLp(12));

        Button save = primaryButton("Save and reload");
        save.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                saveSettings();
            }
        });
        actions.addView(save, buttonLp(12));

        TextView tip = text("Open this screen any time with the gear in the top-right corner, or with a three-finger tap.", 13, MUTED, false);
        tip.setTypeface(Typeface.create("sans-serif", Typeface.ITALIC));
        tip.setPadding(0, dp(12), 0, 0);
        content.addView(tip, wrap());

        return scroll;
    }

    private void loadSettings() {
        urlInput.setText(prefs.getString(MainActivity.KEY_URL, MainActivity.DEFAULT_URL));

        int interval = clamp(
                prefs.getInt(MainActivity.KEY_INTERVAL, MainActivity.DEFAULT_INTERVAL), 4, 600);
        intervalBar.setProgress(interval - 4);

        shuffleSwitch.setChecked(prefs.getBoolean(MainActivity.KEY_SHUFFLE, MainActivity.DEFAULT_SHUFFLE));
        kenBurnsSwitch.setChecked(prefs.getBoolean(MainActivity.KEY_KENBURNS, MainActivity.DEFAULT_KENBURNS));
        clockSwitch.setChecked(prefs.getBoolean(MainActivity.KEY_CLOCK, MainActivity.DEFAULT_CLOCK));
        keepOnSwitch.setChecked(prefs.getBoolean(MainActivity.KEY_KEEP_ON, MainActivity.DEFAULT_KEEP_ON));
        captionsSwitch.setChecked(prefs.getBoolean(MainActivity.KEY_CAPTIONS, MainActivity.DEFAULT_CAPTIONS));
        titleSwitch.setChecked(prefs.getBoolean(MainActivity.KEY_SHOW_TITLE, MainActivity.DEFAULT_SHOW_TITLE));
        nightDimSwitch.setChecked(prefs.getBoolean(MainActivity.KEY_NIGHT_DIM, MainActivity.DEFAULT_NIGHT_DIM));

        float kbSpeed = prefs.getFloat(MainActivity.KEY_KB_SPEED, MainActivity.DEFAULT_KB_SPEED);
        int kbProgress = Math.round((kbSpeed - 0.5f) * 10f);
        kbSpeedBar.setProgress(Math.min(25, Math.max(0, kbProgress)));

        int brightness = clamp(prefs.getInt(MainActivity.KEY_BRIGHTNESS, MainActivity.DEFAULT_BRIGHTNESS), 0, 100);
        brightnessBar.setProgress(brightness);

        updateIntervalLabel();
        updateBrightnessLabel();
        updateKbSpeedLabel();
        updatePreview();
        applyBrightness(brightness);
    }

    private void wireListeners() {
        urlInput.addTextChangedListener(new TextWatcher() {
            @Override
            public void beforeTextChanged(CharSequence s, int start, int count, int after) {
            }

            @Override
            public void onTextChanged(CharSequence s, int start, int before, int count) {
                updatePreview();
            }

            @Override
            public void afterTextChanged(Editable s) {
            }
        });

        urlInput.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_DONE) {
                InputMethodManager imm = (InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
                if (imm != null) {
                    imm.hideSoftInputFromWindow(v.getWindowToken(), 0);
                }
                return true;
            }
            return false;
        });

        intervalBar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar seekBar, int progress, boolean fromUser) {
                updateIntervalLabel();
                updatePreview();
            }

            @Override
            public void onStartTrackingTouch(SeekBar seekBar) {
            }

            @Override
            public void onStopTrackingTouch(SeekBar seekBar) {
            }
        });

        brightnessBar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar seekBar, int progress, boolean fromUser) {
                updateBrightnessLabel();
                applyBrightness(progress);
            }

            @Override
            public void onStartTrackingTouch(SeekBar seekBar) {
            }

            @Override
            public void onStopTrackingTouch(SeekBar seekBar) {
            }
        });

        kbSpeedBar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar seekBar, int progress, boolean fromUser) {
                updateKbSpeedLabel();
                updatePreview();
            }

            @Override
            public void onStartTrackingTouch(SeekBar seekBar) {
            }

            @Override
            public void onStopTrackingTouch(SeekBar seekBar) {
            }
        });

        shuffleSwitch.setOnCheckedChangeListener((buttonView, isChecked) -> updatePreview());
        kenBurnsSwitch.setOnCheckedChangeListener((buttonView, isChecked) -> updatePreview());
        clockSwitch.setOnCheckedChangeListener((buttonView, isChecked) -> updatePreview());
        captionsSwitch.setOnCheckedChangeListener((buttonView, isChecked) -> updatePreview());
        titleSwitch.setOnCheckedChangeListener((buttonView, isChecked) -> updatePreview());
        nightDimSwitch.setOnCheckedChangeListener((buttonView, isChecked) -> updatePreview());
    }

    private float kbSpeedValue() {
        return (kbSpeedBar.getProgress() + 5) / 10f;
    }

    private void updateKbSpeedLabel() {
        int tenths = kbSpeedBar.getProgress() + 5;
        kbSpeedValue.setText((tenths / 10) + "." + (tenths % 10) + "\u00d7");
    }

    private void updatePreview() {
        String url = MainActivity.buildUrl(
                urlInput.getText().toString(),
                intervalBar.getProgress() + 4,
                shuffleSwitch.isChecked(),
                kenBurnsSwitch.isChecked(),
                clockSwitch.isChecked(),
                kbSpeedValue(),
                captionsSwitch.isChecked(),
                titleSwitch.isChecked(),
                nightDimSwitch.isChecked());
        preview.setText(url);
    }

    private void updateIntervalLabel() {
        intervalValue.setText(formatDuration(intervalBar.getProgress() + 4));
    }

    private void updateBrightnessLabel() {
        int value = brightnessBar.getProgress();
        brightnessValue.setText(value == 0 ? "System" : value + "%");
    }

    private void applyBrightness(int value) {
        WindowManager.LayoutParams lp = getWindow().getAttributes();
        if (value <= 0) {
            lp.screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;
        } else {
            lp.screenBrightness = Math.min(1f, Math.max(0.01f, value / 100f));
        }
        getWindow().setAttributes(lp);
    }

    private void resetSettings() {
        urlInput.setText(MainActivity.DEFAULT_URL);
        intervalBar.setProgress(MainActivity.DEFAULT_INTERVAL - 4);
        shuffleSwitch.setChecked(MainActivity.DEFAULT_SHUFFLE);
        kenBurnsSwitch.setChecked(MainActivity.DEFAULT_KENBURNS);
        clockSwitch.setChecked(MainActivity.DEFAULT_CLOCK);
        keepOnSwitch.setChecked(MainActivity.DEFAULT_KEEP_ON);
        captionsSwitch.setChecked(MainActivity.DEFAULT_CAPTIONS);
        titleSwitch.setChecked(MainActivity.DEFAULT_SHOW_TITLE);
        nightDimSwitch.setChecked(MainActivity.DEFAULT_NIGHT_DIM);
        kbSpeedBar.setProgress(Math.round((MainActivity.DEFAULT_KB_SPEED - 0.5f) * 10f));
        brightnessBar.setProgress(MainActivity.DEFAULT_BRIGHTNESS);
        updateIntervalLabel();
        updateBrightnessLabel();
        updateKbSpeedLabel();
        updatePreview();
        applyBrightness(brightnessBar.getProgress());
        Toast.makeText(this, "Defaults restored. Tap Save to apply.", Toast.LENGTH_SHORT).show();
    }

    private void saveSettings() {
        String base = MainActivity.normalizeUrl(urlInput.getText().toString());
        Uri uri = Uri.parse(base);
        if (uri.getHost() == null || uri.getHost().length() == 0) {
            Toast.makeText(this, "Enter a valid URL, e.g. " + MainActivity.DEFAULT_URL, Toast.LENGTH_LONG).show();
            return;
        }

        prefs.edit()
                .putString(MainActivity.KEY_URL, base)
                .putInt(MainActivity.KEY_INTERVAL, intervalBar.getProgress() + 4)
                .putBoolean(MainActivity.KEY_SHUFFLE, shuffleSwitch.isChecked())
                .putBoolean(MainActivity.KEY_KENBURNS, kenBurnsSwitch.isChecked())
                .putBoolean(MainActivity.KEY_CLOCK, clockSwitch.isChecked())
                .putBoolean(MainActivity.KEY_KEEP_ON, keepOnSwitch.isChecked())
                .putFloat(MainActivity.KEY_KB_SPEED, kbSpeedValue())
                .putBoolean(MainActivity.KEY_CAPTIONS, captionsSwitch.isChecked())
                .putBoolean(MainActivity.KEY_SHOW_TITLE, titleSwitch.isChecked())
                .putBoolean(MainActivity.KEY_NIGHT_DIM, nightDimSwitch.isChecked())
                .putInt(MainActivity.KEY_BRIGHTNESS, brightnessBar.getProgress())
                .apply();

        Toast.makeText(this, "Saved", Toast.LENGTH_SHORT).show();
        setResult(RESULT_OK);
        finish();
    }

    private Switch addSwitch(LinearLayout parent, String label) {
        Switch sw = new Switch(this);
        sw.setText(label);
        sw.setTextSize(15);
        sw.setTextColor(TEXT);
        sw.setPadding(0, dp(8), 0, dp(8));
        sw.setThumbTintList(switchThumbTint());
        sw.setTrackTintList(switchTrackTint());
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(4);
        parent.addView(sw, lp);
        return sw;
    }

    private ColorStateList switchThumbTint() {
        return new ColorStateList(
                new int[][]{
                        new int[]{android.R.attr.state_checked},
                        new int[]{}
                },
                new int[]{ACCENT, 0xFF8A7A66});
    }

    private ColorStateList switchTrackTint() {
        return new ColorStateList(
                new int[][]{
                        new int[]{android.R.attr.state_checked},
                        new int[]{}
                },
                new int[]{0x66B3542C, 0xFFD8CBB8});
    }

    private void tintSeekBar(SeekBar bar) {
        bar.setProgressTintList(ColorStateList.valueOf(ACCENT));
        bar.setThumbTintList(ColorStateList.valueOf(ACCENT));
        bar.setProgressBackgroundTintList(ColorStateList.valueOf(0xFFE0D4C2));
    }

    private Button primaryButton(String label) {
        Button button = new Button(this);
        button.setText(label);
        button.setAllCaps(false);
        button.setTextSize(16);
        button.setTextColor(0xFFFFFFFF);
        button.setTypeface(Typeface.create("sans-serif", Typeface.BOLD));
        button.setBackground(buttonBackground(ACCENT, 0xFF8F3F22, 0));
        button.setPadding(dp(24), 0, dp(24), 0);
        button.setMinHeight(dp(54));
        return button;
    }

    private Button secondaryButton(String label) {
        Button button = new Button(this);
        button.setText(label);
        button.setAllCaps(false);
        button.setTextSize(16);
        button.setTextColor(TEXT);
        button.setBackground(buttonBackground(CARD, 0xFFEFE6D8, LINE));
        button.setPadding(dp(24), 0, dp(24), 0);
        button.setMinHeight(dp(54));
        return button;
    }

    private Drawable buttonBackground(int normal, int pressed, int stroke) {
        StateListDrawable states = new StateListDrawable();
        states.addState(new int[]{android.R.attr.state_pressed}, rounded(pressed, stroke, 12));
        states.addState(new int[]{}, rounded(normal, stroke, 12));
        return states;
    }

    private LinearLayout.LayoutParams buttonLp(int leftMargin) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, dp(54));
        lp.leftMargin = dp(leftMargin);
        return lp;
    }

    private LinearLayout card() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setPadding(dp(24), dp(18), dp(24), dp(22));
        layout.setBackground(rounded(CARD, LINE, 16));
        return layout;
    }

    private void addSection(LinearLayout parent, String label) {
        TextView section = text(label, 21, ACCENT, true);
        section.setTypeface(Typeface.create("serif", Typeface.BOLD));
        LinearLayout.LayoutParams lp = wrap();
        lp.bottomMargin = dp(10);
        parent.addView(section, lp);
    }

    private TextView text(String value, int sizeSp, int color, boolean bold) {
        TextView tv = new TextView(this);
        tv.setText(value);
        tv.setTextSize(sizeSp);
        tv.setTextColor(color);
        tv.setTypeface(Typeface.create("sans-serif", bold ? Typeface.BOLD : Typeface.NORMAL));
        return tv;
    }

    private LinearLayout.LayoutParams wrap() {
        return new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
    }

    private GradientDrawable rounded(int fill, int stroke, int radiusDp) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(fill);
        drawable.setCornerRadius(dp(radiusDp));
        if (stroke != 0) {
            drawable.setStroke(dp(1), stroke);
        }
        return drawable;
    }

    private String formatDuration(int seconds) {
        if (seconds < 60) {
            return seconds + "s";
        }
        int minutes = seconds / 60;
        int rest = seconds % 60;
        if (rest == 0) {
            return minutes + "m";
        }
        return minutes + "m " + rest + "s";
    }

    private int clamp(int value, int min, int max) {
        return Math.min(max, Math.max(min, value));
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void hideSystemUi() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            hideSystemUi();
        }
    }
}
