// 与训练器的蓝紫、金色座牌和黑桃标识保持一致。
#import <Cocoa/Cocoa.h>
static NSColor *rgb(unsigned c) {
    return [NSColor colorWithSRGBRed:(c>>16)/255. green:((c>>8)&255)/255. blue:(c&255)/255. alpha:1];
}
static void tile(NSRect rect, CGFloat radius, unsigned top, unsigned bottom) {
    NSGradient *g = [[NSGradient alloc] initWithStartingColor:rgb(bottom) endingColor:rgb(top)];
    [g drawInBezierPath:[NSBezierPath bezierPathWithRoundedRect:rect xRadius:radius yRadius:radius] angle:90];
}
static void card(CGFloat x, CGFloat angle, BOOL gold) {
    [NSGraphicsContext saveGraphicsState];
    NSAffineTransform *t = [NSAffineTransform transform];
    [t translateXBy:x yBy:509]; [t rotateByDegrees:angle]; [t concat];
    NSShadow *shade = [NSShadow new];
    shade.shadowOffset=NSMakeSize(0,-15);
    shade.shadowBlurRadius=22;
    shade.shadowColor=[NSColor colorWithWhite:0 alpha:.38];
    [shade set];
    tile(NSMakeRect(-183,-258,366,516),45,gold?0xffedb8:0xffffff,gold?0xf5b951:0xb0c0ff);
    [[NSShadow new] set];
    if (gold) {
        NSBezierPath *p=[NSBezierPath bezierPath];
        [p moveToPoint:NSMakePoint(0,151)];
        [p curveToPoint:NSMakePoint(-122,-9) controlPoint1:NSMakePoint(-30,105) controlPoint2:NSMakePoint(-122,60)];
        [p curveToPoint:NSMakePoint(-14,-65) controlPoint1:NSMakePoint(-122,-83) controlPoint2:NSMakePoint(-56,-100)];
        [p curveToPoint:NSMakePoint(-57,-135) controlPoint1:NSMakePoint(-19,-104) controlPoint2:NSMakePoint(-37,-122)];
        [p lineToPoint:NSMakePoint(57,-135)];
        [p curveToPoint:NSMakePoint(14,-65) controlPoint1:NSMakePoint(37,-122) controlPoint2:NSMakePoint(19,-104)];
        [p curveToPoint:NSMakePoint(122,-9) controlPoint1:NSMakePoint(56,-100) controlPoint2:NSMakePoint(122,-83)];
        [p curveToPoint:NSMakePoint(0,151) controlPoint1:NSMakePoint(122,60) controlPoint2:NSMakePoint(30,105)];
        [rgb(0x263257) setFill]; [p fill];
    }
    [NSGraphicsContext restoreGraphicsState];
}
int main(int argc,const char *argv[]) {
    @autoreleasepool {
        for (int size=16;size<=512;size*=2) for (int k=1;k<=2;k++) {
            if (size==64) continue;
            int n=size*k;
            NSBitmapImageRep *bitmap=[[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL pixelsWide:n pixelsHigh:n
                bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
            [NSGraphicsContext saveGraphicsState];
            NSGraphicsContext.currentContext=[NSGraphicsContext graphicsContextWithBitmapImageRep:bitmap];
            CGContextScaleCTM(NSGraphicsContext.currentContext.CGContext,n/1024.,n/1024.);
            tile(NSMakeRect(100,100,824,824),184,0x6469b9,0x283458);
            card(404,15,NO); card(591,-12,YES);
            [NSGraphicsContext restoreGraphicsState];
            NSString *file=[NSString stringWithFormat:@"%s/icon_%dx%d%@.png",argv[1],size,size,k==2?@"@2x":@""];
            if (![[bitmap representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:file atomically:YES]) return 1;
        }
    }
    return 0;
}
