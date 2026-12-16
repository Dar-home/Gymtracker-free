package com.gymtracker.abc;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Log;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

@CapacitorPlugin(name = "ExternalBackup")
public class ExternalBackupPlugin extends Plugin {

    private static final String PREFS_NAME = "gymtracker_ext_backup";
    private static final String KEY_TREE_URI = "treeUri";
    private static final String KEY_FOLDER_LABEL = "folderLabel";
    private static final String KEY_LAST_SAVED_MS = "lastSavedMs";
    private static final String DEFAULT_AUTOSAVE_NAME = "gymtracker-autosave.json";
    private static final String ROTATION_PREFIX = "gymtracker-abc-backup-";
    private static final String TAG = "ExternalBackup";

    @PluginMethod
    public void getBackupFolderInfo(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String treeUriStr = prefs.getString(KEY_TREE_URI, "");
        String label = prefs.getString(KEY_FOLDER_LABEL, "");
        long lastSavedMs = prefs.getLong(KEY_LAST_SAVED_MS, 0L);

        boolean linked = false;
        if (treeUriStr != null && !treeUriStr.isEmpty()) {
            linked = hasTreePermission(Uri.parse(treeUriStr));
            if (!linked) {
                prefs.edit().remove(KEY_TREE_URI).remove(KEY_FOLDER_LABEL).apply();
                label = "";
            }
        }

        JSObject ret = new JSObject();
        ret.put("linked", linked);
        ret.put("folderLabel", label);
        ret.put("lastSavedMs", lastSavedMs);
        ret.put("supportsDownloads", Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q);
        call.resolve(ret);
    }

    @PluginMethod
    public void unlinkBackupFolder(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String treeUriStr = prefs.getString(KEY_TREE_URI, "");
        if (treeUriStr != null && !treeUriStr.isEmpty()) {
            try {
                getContext().getContentResolver().releasePersistableUriPermission(
                    Uri.parse(treeUriStr),
                    Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                );
            } catch (Throwable ignored) {}
        }
        prefs.edit().remove(KEY_TREE_URI).remove(KEY_FOLDER_LABEL).apply();
        call.resolve();
    }

    @PluginMethod
    public void pickBackupFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
        );
        startActivityForResult(call, intent, "onPickFolderResult");
    }

    @ActivityCallback
    private void onPickFolderResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            ret.put("linked", false);
            call.resolve(ret);
            return;
        }

        Uri treeUri = result.getData().getData();
        int takeFlags = result.getData().getFlags()
            & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        if (takeFlags == 0) {
            takeFlags = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
        }

        try {
            getContext().getContentResolver().takePersistableUriPermission(treeUri, takeFlags);
        } catch (SecurityException e) {
            call.reject("Permesso persistente sulla cartella negato", e);
            return;
        }

        String label = extractTreeLabel(treeUri);
        getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
            .putString(KEY_TREE_URI, treeUri.toString())
            .putString(KEY_FOLDER_LABEL, label)
            .apply();

        String existingContent = null;
        try {
            Uri existingDoc = findChildDocument(treeUri, DEFAULT_AUTOSAVE_NAME);
            if (existingDoc != null) {
                existingContent = readTextFromUri(existingDoc);
            }
        } catch (Throwable ignored) {}

        JSObject ret = new JSObject();
        ret.put("cancelled", false);
        ret.put("linked", true);
        ret.put("folderLabel", label);
        ret.put("hasExistingBackup", existingContent != null && !existingContent.trim().isEmpty());
        if (existingContent != null) {
            ret.put("existingContent", existingContent);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void readAutoBackup(PluginCall call) {
        String content = null;
        String filename = "";
        String source = "";

        // 1. Auto-backup nella cartella collegata (gymtracker-autosave.json)
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String treeUriStr = prefs.getString(KEY_TREE_URI, "");
        if (treeUriStr != null && !treeUriStr.isEmpty()) {
            Uri treeUri = Uri.parse(treeUriStr);
            if (hasTreePermission(treeUri)) {
                try {
                    Uri doc = findChildDocument(treeUri, DEFAULT_AUTOSAVE_NAME);
                    if (doc != null) {
                        String text = readTextFromUri(doc);
                        if (text != null && !text.trim().isEmpty()) {
                            content = text;
                            filename = DEFAULT_AUTOSAVE_NAME;
                            source = "folder";
                        }
                    }
                } catch (Throwable err) {
                    Log.w(TAG, "Lettura auto-backup dalla cartella collegata non riuscita", err);
                }
            }
        }

        // 2. Fallback: Download/GymTracker/gymtracker-autosave.json oppure il backup ruotato più recente
        if (content == null) {
            try {
                String[] candidate = readDownloadAutoBackup();
                if (candidate != null) {
                    content = candidate[0];
                    filename = candidate[1];
                    source = "downloads";
                }
            } catch (Throwable err) {
                Log.w(TAG, "Lettura auto-backup da Download non riuscita", err);
            }
        }

        JSObject ret = new JSObject();
        ret.put("found", content != null && !content.trim().isEmpty());
        if (content != null) {
            ret.put("content", content);
            ret.put("filename", filename);
            ret.put("source", source);
        }
        call.resolve(ret);
    }

    private String[] readDownloadAutoBackup() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentResolver cr = getContext().getContentResolver();
            Uri collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
            String relPath = Environment.DIRECTORY_DOWNLOADS + "/GymTracker/";
            String[] proj = { MediaStore.Downloads._ID, MediaStore.Downloads.DISPLAY_NAME };
            String sortOrder = MediaStore.Downloads.DATE_MODIFIED + " DESC, " + MediaStore.Downloads._ID + " DESC";
            String[] queries = { "name", "prefix" };
            for (String mode : queries) {
                String sel;
                String[] args;
                if ("name".equals(mode)) {
                    sel = MediaStore.Downloads.DISPLAY_NAME + "=? AND " + MediaStore.Downloads.RELATIVE_PATH + "=?";
                    args = new String[] { DEFAULT_AUTOSAVE_NAME, relPath };
                } else {
                    sel = MediaStore.Downloads.DISPLAY_NAME + " LIKE ? AND " + MediaStore.Downloads.RELATIVE_PATH + "=?";
                    args = new String[] { ROTATION_PREFIX + "%", relPath };
                }
                try (Cursor c = cr.query(collection, proj, sel, args, sortOrder)) {
                    if (c != null) {
                        while (c.moveToNext()) {
                            long id = c.getLong(0);
                            String name = c.getString(1);
                            Uri docUri = ContentUris.withAppendedId(collection, id);
                            try {
                                String text = readTextFromUri(docUri);
                                if (text != null && !text.trim().isEmpty()) {
                                    return new String[] { text, name != null ? name : DEFAULT_AUTOSAVE_NAME };
                                }
                            } catch (Throwable ignored) {
                                // prova il file successivo
                            }
                        }
                    }
                } catch (Throwable err) {
                    Log.w(TAG, "Query MediaStore backup non riuscita", err);
                }
            }
            return null;
        }

        File downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
        File dir = new File(downloads, "GymTracker");
        File autosave = new File(dir, DEFAULT_AUTOSAVE_NAME);
        String text = tryReadFileText(autosave);
        if (text != null) return new String[] { text, DEFAULT_AUTOSAVE_NAME };
        File[] files = dir.listFiles();
        if (files != null) {
            List<File> backups = new ArrayList<>();
            for (File f : files) {
                if (f.isFile() && f.getName().startsWith(ROTATION_PREFIX)) backups.add(f);
            }
            Collections.sort(backups, (a, b) -> Long.compare(b.lastModified(), a.lastModified()));
            for (File f : backups) {
                String content = tryReadFileText(f);
                if (content != null) return new String[] { content, f.getName() };
            }
        }
        return null;
    }

    private String tryReadFileText(File file) {
        if (file == null || !file.isFile()) return null;
        try (FileInputStream fis = new FileInputStream(file)) {
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int len;
            while ((len = fis.read(buf)) != -1) {
                baos.write(buf, 0, len);
            }
            String text = baos.toString("UTF-8");
            return text.trim().isEmpty() ? null : text;
        } catch (Throwable ignored) {
            return null;
        }
    }

    @PluginMethod
    public void pickBackupFile(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "application/json", "text/plain", "*/*" });
        startActivityForResult(call, intent, "onPickFileResult");
    }

    @ActivityCallback
    private void onPickFileResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }
        Uri docUri = result.getData().getData();
        try {
            String content = readTextFromUri(docUri);
            String fileName = queryDisplayName(docUri);
            JSObject ret = new JSObject();
            ret.put("cancelled", false);
            ret.put("fileName", fileName);
            ret.put("content", content);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Impossibile leggere il file selezionato", e);
        }
    }

    @PluginMethod
    public void saveToDownloads(PluginCall call) {
        String filename = sanitizeFilename(call.getString("filename", "gymtracker-backup.json"));
        String content = call.getString("content", "");
        String mimeType = call.getString("mimeType", "application/json");
        String rotationPrefix = call.getString("rotationPrefix", "");
        Integer rotationKeepOpt = call.getInt("rotationKeep", 3);
        int rotationKeep = rotationKeepOpt == null ? 3 : Math.max(1, rotationKeepOpt);
        try {
            String savedPath = writeToDownloads(filename, content, mimeType);
            if (rotationPrefix != null && !rotationPrefix.trim().isEmpty()) {
                try {
                    pruneOldDownloads(rotationPrefix.trim(), rotationKeep, filename);
                } catch (Throwable pruneErr) {
                    Log.w(TAG, "Pulizia dei backup vecchi non riuscita", pruneErr);
                }
            }
            long now = System.currentTimeMillis();
            getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
                .putLong(KEY_LAST_SAVED_MS, now)
                .apply();
            JSObject ret = new JSObject();
            ret.put("saved", true);
            ret.put("path", savedPath);
            ret.put("savedAtMs", now);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Salvataggio in Download/GymTracker non riuscito", e);
        }
    }

    /**
     * Mantiene solo i backup più recenti con il prefisso indicato: dopo aver
     * scritto il nuovo file, elimina i più vecchi oltre il limite.
     */
    private void pruneOldDownloads(String prefix, int keep, String currentName) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            pruneOldDownloadsMediaStore(prefix, keep, currentName);
        } else {
            pruneOldDownloadsLegacy(prefix, keep, currentName);
        }
    }

    private void pruneOldDownloadsMediaStore(String prefix, int keep, String currentName) {
        ContentResolver cr = getContext().getContentResolver();
        Uri collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
        String relPath = Environment.DIRECTORY_DOWNLOADS + "/GymTracker/";
        String[] proj = {
            MediaStore.Downloads._ID,
            MediaStore.Downloads.DISPLAY_NAME,
            MediaStore.Downloads.DATE_MODIFIED
        };
        String sel = MediaStore.Downloads.DISPLAY_NAME + " LIKE ? AND " + MediaStore.Downloads.RELATIVE_PATH + "=?";
        String[] args = { prefix + "%", relPath };
        String sortOrder = MediaStore.Downloads.DATE_MODIFIED + " DESC, " + MediaStore.Downloads._ID + " DESC";

        List<Long> ids = new ArrayList<>();
        List<String> names = new ArrayList<>();
        try (Cursor c = cr.query(collection, proj, sel, args, sortOrder)) {
            if (c != null) {
                while (c.moveToNext()) {
                    ids.add(c.getLong(0));
                    String name = c.getString(1);
                    names.add(name == null ? "" : name);
                }
            }
        } catch (Throwable err) {
            Log.w(TAG, "Lettura elenco backup non riuscita", err);
            return;
        }
        if (ids.size() <= keep) return;

        // Il backup appena scritto non va mai eliminato, anche se la data
        // modificata non fosse ancora aggiornata nel database MediaStore.
        List<Integer> order = new ArrayList<>();
        if (currentName != null && !currentName.isEmpty()) {
            for (int i = 0; i < names.size(); i++) {
                if (currentName.equals(names.get(i))) order.add(i);
            }
        }
        for (int i = 0; i < names.size(); i++) {
            if (currentName == null || !currentName.equals(names.get(i))) order.add(i);
        }

        List<String> keptNames = new ArrayList<>();
        for (Integer idx : order) {
            String name = names.get(idx);
            if (keptNames.contains(name)) continue;
            if (keptNames.size() < keep) {
                keptNames.add(name);
                continue;
            }
            long id = ids.get(idx);
            try {
                cr.delete(ContentUris.withAppendedId(collection, id), null, null);
            } catch (Throwable err) {
                Log.w(TAG, "Impossibile eliminare il vecchio backup " + name, err);
            }
        }
    }

    private void pruneOldDownloadsLegacy(String prefix, int keep, String currentName) {
        File downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
        File dir = new File(downloads, "GymTracker");
        File[] files = dir.listFiles();
        if (files == null || files.length == 0) return;

        List<File> backups = new ArrayList<>();
        for (File f : files) {
            if (f.isFile() && f.getName().startsWith(prefix)) backups.add(f);
        }
        if (backups.size() <= keep) return;
        Collections.sort(backups, (a, b) -> Long.compare(b.lastModified(), a.lastModified()));

        List<String> keptNames = new ArrayList<>();
        if (currentName != null && !currentName.isEmpty()) keptNames.add(currentName);
        for (File f : backups) {
            if (keptNames.contains(f.getName())) continue;
            if (keptNames.size() < keep) {
                keptNames.add(f.getName());
                continue;
            }
            if (!f.delete()) {
                Log.w(TAG, "Impossibile eliminare il vecchio backup " + f.getName());
            }
        }
    }

    @PluginMethod
    public void syncToLinkedFolder(PluginCall call) {
        String filename = sanitizeFilename(call.getString("filename", DEFAULT_AUTOSAVE_NAME));
        String content = call.getString("content", "");
        Boolean fallbackOpt = call.getBoolean("fallbackDownloads", true);
        boolean fallbackDownloads = fallbackOpt == null || fallbackOpt;

        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String treeUriStr = prefs.getString(KEY_TREE_URI, "");

        if (treeUriStr != null && !treeUriStr.isEmpty()) {
            Uri treeUri = Uri.parse(treeUriStr);
            if (hasTreePermission(treeUri)) {
                try {
                    writeToSafFolder(treeUri, filename, "application/json", content);
                    long now = System.currentTimeMillis();
                    prefs.edit().putLong(KEY_LAST_SAVED_MS, now).apply();
                    JSObject ret = new JSObject();
                    ret.put("saved", true);
                    ret.put("mode", "folder");
                    ret.put("path", prefs.getString(KEY_FOLDER_LABEL, "Cartella collegata") + "/" + filename);
                    ret.put("savedAtMs", now);
                    call.resolve(ret);
                    return;
                } catch (Exception ignored) {
                    // Prova fallback in Downloads
                }
            }
        }

        if (fallbackDownloads && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                String path = writeToDownloads(filename, content, "application/json");
                long now = System.currentTimeMillis();
                prefs.edit().putLong(KEY_LAST_SAVED_MS, now).apply();
                JSObject ret = new JSObject();
                ret.put("saved", true);
                ret.put("mode", "downloads");
                ret.put("path", path);
                ret.put("savedAtMs", now);
                call.resolve(ret);
                return;
            } catch (Exception ignored) {}
        }

        JSObject ret = new JSObject();
        ret.put("saved", false);
        ret.put("mode", "none");
        call.resolve(ret);
    }

    private boolean hasTreePermission(Uri treeUri) {
        try {
            for (android.content.UriPermission p : getContext().getContentResolver().getPersistedUriPermissions()) {
                if (p.getUri().equals(treeUri) && p.isWritePermission() && p.isReadPermission()) {
                    return true;
                }
            }
        } catch (Throwable ignored) {}
        return false;
    }

    private String extractTreeLabel(Uri treeUri) {
        try {
            String docId = DocumentsContract.getTreeDocumentId(treeUri);
            if (docId != null) {
                int colon = docId.indexOf(':');
                String sub = colon >= 0 ? docId.substring(colon + 1) : docId;
                if (!sub.isEmpty()) return sub;
                return "Memoria dispositivo";
            }
        } catch (Throwable ignored) {}
        return "Cartella esterna";
    }

    private Uri findChildDocument(Uri treeUri, String displayName) {
        ContentResolver cr = getContext().getContentResolver();
        String treeDocId = DocumentsContract.getTreeDocumentId(treeUri);
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, treeDocId);
        String[] proj = {
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME
        };
        try (Cursor c = cr.query(childrenUri, proj, null, null, null)) {
            if (c != null) {
                while (c.moveToNext()) {
                    String name = c.getString(1);
                    if (displayName.equalsIgnoreCase(name)) {
                        String docId = c.getString(0);
                        return DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
                    }
                }
            }
        } catch (Throwable ignored) {}
        return null;
    }

    private void writeToSafFolder(Uri treeUri, String filename, String mimeType, String content) throws Exception {
        ContentResolver cr = getContext().getContentResolver();
        Uri docUri = findChildDocument(treeUri, filename);
        if (docUri == null) {
            String treeDocId = DocumentsContract.getTreeDocumentId(treeUri);
            Uri parentUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, treeDocId);
            docUri = DocumentsContract.createDocument(cr, parentUri, mimeType, filename);
        }
        if (docUri == null) {
            throw new IllegalStateException("Impossibile creare file nella cartella SAF");
        }
        try (OutputStream os = cr.openOutputStream(docUri, "wt")) {
            if (os == null) throw new IllegalStateException("OutputStream nullo");
            os.write(content.getBytes(StandardCharsets.UTF_8));
            os.flush();
        }
    }

    private String writeToDownloads(String filename, String content, String mimeType) throws Exception {
        byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentResolver cr = getContext().getContentResolver();
            Uri collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
            String relPath = Environment.DIRECTORY_DOWNLOADS + "/GymTracker/";

            String[] proj = { MediaStore.Downloads._ID };
            String sel = MediaStore.Downloads.DISPLAY_NAME + "=? AND " + MediaStore.Downloads.RELATIVE_PATH + "=?";
            String sortOrder = MediaStore.Downloads._ID + " DESC";
            try (Cursor c = cr.query(collection, proj, sel, new String[] { filename, relPath }, sortOrder)) {
                if (c != null) {
                    while (c.moveToNext()) {
                        long id = c.getLong(0);
                        Uri candidateUri = ContentUris.withAppendedId(collection, id);
                        try (OutputStream os = cr.openOutputStream(candidateUri, "wt")) {
                            if (os != null) {
                                os.write(bytes);
                                os.flush();
                                return "Download/GymTracker/" + filename;
                            }
                        } catch (Throwable ignored) {
                            // Record orfano di una vecchia installazione: prova il record successivo o creane uno nuovo
                        }
                    }
                }
            } catch (Throwable ignored) {}

            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, filename);
            values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
            values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/GymTracker");
            values.put(MediaStore.Downloads.IS_PENDING, 1);

            Uri itemUri = cr.insert(collection, values);
            if (itemUri == null) {
                throw new IllegalStateException("MediaStore insert ha restituito null");
            }
            try {
                try (OutputStream os = cr.openOutputStream(itemUri, "wt")) {
                    if (os == null) throw new IllegalStateException("OutputStream nullo");
                    os.write(bytes);
                    os.flush();
                }
                ContentValues doneValues = new ContentValues();
                doneValues.put(MediaStore.Downloads.IS_PENDING, 0);
                cr.update(itemUri, doneValues, null, null);
                return "Download/GymTracker/" + filename;
            } catch (Exception writeErr) {
                try {
                    cr.delete(itemUri, null, null);
                } catch (Throwable ignoredDel) {}
                throw writeErr;
            }
        } else {
            File downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
            File dir = new File(downloads, "GymTracker");
            if (!dir.exists() && !dir.mkdirs()) {
                dir = getContext().getExternalFilesDir(null);
            }
            File target = new File(dir, filename);
            try (FileOutputStream fos = new FileOutputStream(target, false)) {
                fos.write(bytes);
                fos.flush();
            }
            return target.getAbsolutePath();
        }
    }

    private String readTextFromUri(Uri uri) throws Exception {
        try (InputStream is = getContext().getContentResolver().openInputStream(uri)) {
            if (is == null) throw new IllegalStateException("InputStream nullo");
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int len;
            while ((len = is.read(buf)) != -1) {
                baos.write(buf, 0, len);
            }
            return baos.toString("UTF-8");
        }
    }

    private String queryDisplayName(Uri uri) {
        try (Cursor c = getContext().getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                String n = c.getString(0);
                if (n != null && !n.trim().isEmpty()) return n;
            }
        } catch (Throwable ignored) {}
        return "backup.json";
    }

    private static String sanitizeFilename(String name) {
        if (name == null || name.trim().isEmpty()) return DEFAULT_AUTOSAVE_NAME;
        return name.trim().replaceAll("[^a-zA-Z0-9._-]", "_");
    }
}
