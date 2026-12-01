package app.dailyos.habits;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.widget.RemoteViews;

public class HabitWidget4x2Provider extends AppWidgetProvider {

    private static final String TAG = "HabitWidget4x2";
    public static final String PREFS_NAME = "habbitrack_widget_prefs";
    public static final String KEY_STREAK = "widget_4x2_streak";
    public static final String KEY_HABIT_1_NAME = "widget_h1_name";
    public static final String KEY_HABIT_1_DONE = "widget_h1_done";
    public static final String KEY_HABIT_2_NAME = "widget_h2_name";
    public static final String KEY_HABIT_2_DONE = "widget_h2_done";
    public static final String KEY_HABIT_3_NAME = "widget_h3_name";
    public static final String KEY_HABIT_3_DONE = "widget_h3_done";
    public static final String KEY_THEME = "widget_theme";

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateWidget(context, appWidgetManager, appWidgetId);
        }
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager appWidgetManager, int appWidgetId, Bundle newOptions) {
        super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions);
        updateWidget(context, appWidgetManager, appWidgetId);
    }

    public static void updateWidget(Context context, AppWidgetManager appWidgetManager, int appWidgetId) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String streak = prefs.getString(KEY_STREAK, "0");
            String theme = prefs.getString(KEY_THEME, "light");

            String h1Name = prefs.getString(KEY_HABIT_1_NAME, "Add your first habit");
            boolean h1Done = prefs.getBoolean(KEY_HABIT_1_DONE, false);
            String h2Name = prefs.getString(KEY_HABIT_2_NAME, "");
            boolean h2Done = prefs.getBoolean(KEY_HABIT_2_DONE, false);
            String h3Name = prefs.getString(KEY_HABIT_3_NAME, "");
            boolean h3Done = prefs.getBoolean(KEY_HABIT_3_DONE, false);

            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_4x2);
            views.setTextViewText(R.id.widget_4x2_streak, streak != null ? streak : "0");

            // Habit 1
            views.setTextViewText(R.id.widget_4x2_name_1, (h1Name != null && !h1Name.trim().isEmpty()) ? h1Name : "Add your first habit");
            views.setTextViewText(R.id.widget_4x2_check_1, h1Done ? "✓" : "○");
            views.setTextColor(R.id.widget_4x2_check_1, h1Done ? Color.parseColor("#14B8A6") : Color.parseColor("#94A3B8"));

            // Habit 2
            if (h2Name != null && !h2Name.trim().isEmpty()) {
                views.setViewVisibility(R.id.widget_4x2_row_2, View.VISIBLE);
                views.setTextViewText(R.id.widget_4x2_name_2, h2Name);
                views.setTextViewText(R.id.widget_4x2_check_2, h2Done ? "✓" : "○");
                views.setTextColor(R.id.widget_4x2_check_2, h2Done ? Color.parseColor("#14B8A6") : Color.parseColor("#94A3B8"));
            } else {
                views.setViewVisibility(R.id.widget_4x2_row_2, View.GONE);
            }

            // Habit 3
            if (h3Name != null && !h3Name.trim().isEmpty()) {
                views.setViewVisibility(R.id.widget_4x2_row_3, View.VISIBLE);
                views.setTextViewText(R.id.widget_4x2_name_3, h3Name);
                views.setTextViewText(R.id.widget_4x2_check_3, h3Done ? "✓" : "○");
                views.setTextColor(R.id.widget_4x2_check_3, h3Done ? Color.parseColor("#14B8A6") : Color.parseColor("#94A3B8"));
            } else {
                views.setViewVisibility(R.id.widget_4x2_row_3, View.GONE);
            }

            // Theme styling (uses only setBackgroundResource + setTextColor, identical to 2x2 widget)
            if ("dark".equalsIgnoreCase(theme)) {
                views.setInt(R.id.widget_4x2_root, "setBackgroundResource", R.drawable.widget_bg_dark);
                views.setTextColor(R.id.widget_4x2_streak, Color.parseColor("#F8FAFC"));
                views.setTextColor(R.id.widget_4x2_title, Color.parseColor("#F8FAFC"));
                views.setTextColor(R.id.widget_4x2_name_1, Color.parseColor("#E2E8F0"));
                views.setTextColor(R.id.widget_4x2_name_2, Color.parseColor("#E2E8F0"));
                views.setTextColor(R.id.widget_4x2_name_3, Color.parseColor("#E2E8F0"));
                views.setTextColor(R.id.widget_4x2_add, Color.parseColor("#E2E8F0"));
            } else if ("gold".equalsIgnoreCase(theme)) {
                views.setInt(R.id.widget_4x2_root, "setBackgroundResource", R.drawable.widget_bg_gold);
                views.setTextColor(R.id.widget_4x2_streak, Color.parseColor("#854D0E"));
                views.setTextColor(R.id.widget_4x2_title, Color.parseColor("#854D0E"));
                views.setTextColor(R.id.widget_4x2_name_1, Color.parseColor("#713F12"));
                views.setTextColor(R.id.widget_4x2_name_2, Color.parseColor("#713F12"));
                views.setTextColor(R.id.widget_4x2_name_3, Color.parseColor("#713F12"));
                views.setTextColor(R.id.widget_4x2_add, Color.parseColor("#854D0E"));
            } else {
                views.setInt(R.id.widget_4x2_root, "setBackgroundResource", R.drawable.widget_bg_light);
                views.setTextColor(R.id.widget_4x2_streak, Color.parseColor("#0F172A"));
                views.setTextColor(R.id.widget_4x2_title, Color.parseColor("#0F172A"));
                views.setTextColor(R.id.widget_4x2_name_1, Color.parseColor("#334155"));
                views.setTextColor(R.id.widget_4x2_name_2, Color.parseColor("#334155"));
                views.setTextColor(R.id.widget_4x2_name_3, Color.parseColor("#334155"));
                views.setTextColor(R.id.widget_4x2_add, Color.parseColor("#0D7B6C"));
            }

            // Tap opens Today (MainActivity)
            Intent intent = new Intent(context, MainActivity.class);
            intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent pendingIntent = PendingIntent.getActivity(
                context,
                1,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            views.setOnClickPendingIntent(R.id.widget_4x2_root, pendingIntent);

            // Tap '+' button opens New Habit
            Intent addIntent = new Intent(context, MainActivity.class);
            addIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            addIntent.putExtra("navigate_to", "/new-habit");
            PendingIntent addPendingIntent = PendingIntent.getActivity(
                context,
                2,
                addIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            views.setOnClickPendingIntent(R.id.widget_4x2_add, addPendingIntent);

            appWidgetManager.updateAppWidget(appWidgetId, views);
        } catch (Throwable t) {
            Log.e(TAG, "Failed to update 4x2 widget", t);
            try {
                RemoteViews fallback = new RemoteViews(context.getPackageName(), R.layout.widget_4x2);
                appWidgetManager.updateAppWidget(appWidgetId, fallback);
            } catch (Throwable ignored) {}
        }
    }
}
