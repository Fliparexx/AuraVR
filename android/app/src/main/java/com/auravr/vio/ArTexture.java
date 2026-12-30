// SPDX-License-Identifier: GPL-3.0-only
package com.auravr.vio;

import android.opengl.EGL14;
import android.opengl.EGLConfig;
import android.opengl.EGLContext;
import android.opengl.EGLDisplay;
import android.opengl.EGLSurface;
import android.opengl.GLES11Ext;
import android.opengl.GLES20;

/** Offscreen target for ARCore. The viewer keeps its own WebView GL surface. */
final class ArTexture implements AutoCloseable {
    private EGLDisplay display;
    private EGLContext context;
    private EGLSurface surface;
    private final int[] texture = new int[1];

    int open() {
        display = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY);
        check(EGL14.eglInitialize(display, null, 0, null, 0));
        int[] attributes = {EGL14.EGL_SURFACE_TYPE, EGL14.EGL_PBUFFER_BIT,
            EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT, EGL14.EGL_NONE};
        EGLConfig[] configs = new EGLConfig[1];
        int[] count = new int[1];
        check(EGL14.eglChooseConfig(display, attributes, 0, configs, 0, 1, count, 0) && count[0] > 0);
        context = EGL14.eglCreateContext(display, configs[0], EGL14.EGL_NO_CONTEXT,
            new int[]{EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE}, 0);
        surface = EGL14.eglCreatePbufferSurface(display, configs[0],
            new int[]{EGL14.EGL_WIDTH, 1, EGL14.EGL_HEIGHT, 1, EGL14.EGL_NONE}, 0);
        check(EGL14.eglMakeCurrent(display, surface, surface, context));
        GLES20.glGenTextures(1, texture, 0);
        GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, texture[0]);
        check(texture[0] != 0 && GLES20.glGetError() == GLES20.GL_NO_ERROR);
        return texture[0];
    }

    private static void check(boolean ok) {
        if (!ok) throw new IllegalStateException("EGL " + EGL14.eglGetError());
    }

    @Override public void close() {
        if (display == null || display == EGL14.EGL_NO_DISPLAY) return;
        if (texture[0] != 0) GLES20.glDeleteTextures(1, texture, 0);
        EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT);
        if (surface != null) EGL14.eglDestroySurface(display, surface);
        if (context != null) EGL14.eglDestroyContext(display, context);
        EGL14.eglTerminate(display);
        EGL14.eglReleaseThread();
    }
}
