// SPDX-License-Identifier: GPL-3.0-only
package com.auravr.vio;

import android.content.Context;
import android.graphics.*;
import android.view.View;
import java.util.Random;

/** A static panoramic illustration drawn at the card's real pixel density. */
final class VisorArt extends View {
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
    VisorArt(Context context) {
        super(context);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }
    private void shape(Canvas c, Path path, int color, float width) {
        p.setColor(color);
        p.setStyle(width == 0 ? Paint.Style.FILL : Paint.Style.STROKE);
        p.setStrokeWidth(width);
        c.drawPath(path, p);
    }
    private void glow(Canvas c, float x, float y, float radius, int color) {
        p.setStyle(Paint.Style.FILL);
        p.setColor(Color.WHITE);
        p.setShader(new RadialGradient(x,y,radius,color,color & 0xffffff,Shader.TileMode.CLAMP));
        c.drawCircle(x,y,radius,p);
        p.setShader(null);
    }
    private void mountain(Canvas c, Random r, float base, float variance, int color, int rim) {
        Path path = new Path();
        path.moveTo(-16,base);
        for (int x=-12; x<=414; x+=5) {
            float distance = Math.abs(x-200f)/200f;
            path.lineTo(x,base - distance*variance*(.75f+.19f*(float)Math.sin(.072*x)+.17f*r.nextFloat())
                + 2*r.nextFloat());
        }
        shape(c,path,rim,1);
        path.lineTo(414,186); path.lineTo(-16,186); path.close();
        shape(c,path,color,0);
    }
    @Override protected void onDraw(Canvas c) {
        p.reset();
        p.setAntiAlias(true);
        c.save();
        c.scale(getWidth()/400f,getHeight()/182f);
        p.setShader(new LinearGradient(0,0,368,128,new int[]{0xff291e66,0xff243576,0xff085375},
            null,Shader.TileMode.CLAMP));
        c.drawRect(0,0,400,182,p);
        p.setShader(null);
        glow(c,69,110,135,0xcda876ff);
        glow(c,302,94,150,0xcc22f4ee);
        Random r = new Random(46);
        for (int i=0;i<119;i++) {
            p.setColor(i%4==0 ? 0xc3ffffff : 0x70bdd8fa);
            c.drawCircle(r.nextFloat()*400,r.nextFloat()*130,.25f+r.nextFloat()*.7f,p);
        }
        p.setStrokeWidth(1);
        for (int i=0;i<3;i++) {
            p.setShader(new LinearGradient(26,112,310,0,0x11ffffff,0x96b4ffff,Shader.TileMode.CLAMP));
            c.drawLine(12+i*113,92-i*13,63+i*113,56-i*13,p);
        }
        p.setShader(null);
        mountain(c,r,142,70,0xff374487,0x786ed8fa);
        mountain(c,r,146,52,0xff1c2c60,0xc884aaff);
        mountain(c,r,156,43,0xff111d40,0x663386ca);
        p.setColor(0x6647b2dd);
        for (int x=-480;x<900;x+=50) c.drawLine(200,128,x,190,p);
        for (float y:new float[]{148,154,164,180}) c.drawLine(0,y,400,y,p);
        c.restore();
        c.save();
        c.translate(getWidth()*.5f,getHeight()*.49f);
        float scale=Math.min(getWidth()/368f,getHeight()/166f);
        c.scale(scale,scale);
        glow(c,0,8,116,0x995adffc);
        c.rotate(-8);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(.85f);
        p.setColor(0x7eb1f9ff);
        c.drawOval(-118,-53,118,53,p);
        p.setColor(0x4bdef3ff);
        c.drawOval(-134,-63,134,63,p);
        p.setStyle(Paint.Style.FILL);
        p.setColor(0xff9bffff);
        c.drawCircle(102,-27,2.5f,p); c.drawCircle(-115,17,2,p);
        // Fabric head strap and the pearl shell.
        Path strap=new Path();
        strap.moveTo(-76,-5); strap.cubicTo(-68,-71,50,-81,73,-4);
        shape(c,strap,0xFF172344,18);
        shape(c,strap,0xff485689,3);
        p.setStyle(Paint.Style.FILL);
        p.setColor(0xff899fcf); c.drawRoundRect(-91,-16,91,22,8,8,p);
        p.setColor(0xff1b2a56); c.drawRoundRect(-94,-11,94,16,5,5,p);
        Path visor=new Path();
        visor.moveTo(-81,-12); visor.quadTo(-81,-37,-57,-39);
        visor.quadTo(0,-46,57,-39); visor.quadTo(81,-37,81,-12);
        visor.lineTo(78,16); visor.quadTo(75,42,51,42);
        visor.lineTo(29,42); visor.cubicTo(11,42,16,22,0,22);
        visor.cubicTo(-16,22,-11,42,-29,42); visor.lineTo(-51,42);
        visor.quadTo(-75,42,-78,16); visor.close();
        c.translate(0,5); shape(c,visor,0xff53629e,0); c.translate(0,-5);
        p.setShader(new LinearGradient(-62,-42,-6,44,0xfff3ffff,0xff849ad5,Shader.TileMode.CLAMP));
        shape(c,visor,Color.WHITE,0); p.setShader(null);
        shape(c,visor,0xffdbffff,1.4f);
        c.scale(.923f,.855f); c.translate(0,1);
        p.setShader(new LinearGradient(-60,-36,68,33,new int[]{0xff3e4a8e,0xff0a1031,0xff112750},
            null,Shader.TileMode.CLAMP));
        shape(c,visor,Color.WHITE,0); p.setShader(null);
        shape(c,visor,0xff172150,2);
        c.clipPath(visor);
        glow(c,-48,-27,69,0x9c8850e1); glow(c,54,19,72,0xa8078ace);
        Path shine=new Path();
        shine.moveTo(-90,-32); shine.lineTo(90,-45); shine.lineTo(90,-21);
        shine.quadTo(-25,-27,-90,19); shine.close();
        shape(c,shine,0x278bddff,0);
        for(int sign : new int[]{-1,1}) {
            p.setStyle(Paint.Style.FILL); p.setColor(0xff111638);
            c.drawCircle(63*sign,11,5,p);
            p.setColor(0xff66ebff); c.drawCircle(63*sign,11,2,p);
        }
        Path logo=new Path();
        logo.moveTo(-16,8); logo.lineTo(-2,-13); logo.lineTo(7,3); logo.lineTo(15,-11);
        p.setStrokeJoin(Paint.Join.ROUND); p.setStrokeCap(Paint.Cap.ROUND);
        shape(c,logo,0xff7efbff,4);
        c.restore();
    }
}
