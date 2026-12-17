// 仅独立测试包编译此入口。每次构建分配不同的测试包标识，绝不使用正式应用存档。
#define TRAINER_TEST
#import "../macos/main.m"
@interface WindowTest : Trainer
@property(copy) NSString *mode;
@property(copy) NSString *output;
@end

@implementation WindowTest
- (NSString *)coachRuntime {
    return [self.mode isEqualToString:@"missing"] ? @"/nonexistent/coach" : [super coachRuntime];
}
- (void)finish:(NSString *)result {
    NSString *path = [self.output stringByAppendingPathComponent:[self.mode stringByAppendingString:@".log"]];
    [result writeToFile:path atomically:YES encoding:NSUTF8StringEncoding error:nil];
    [self.window performClose:nil];
}
- (void)webView:(WKWebView *)view didFinishNavigation:(WKNavigation *)navigation {
    NSString *script = [NSString stringWithContentsOfFile:[self.output stringByAppendingPathComponent:@"mac-flow.js"]
        encoding:NSUTF8StringEncoding error:nil];
    [view callAsyncJavaScript:script arguments:@{@"mode": self.mode} inFrame:nil inContentWorld:WKContentWorld.pageWorld
        completionHandler:^(id value,NSError *error) {
        NSString *result = error ? error.userInfo.description : [value description];
        WKSnapshotConfiguration *cfg = [WKSnapshotConfiguration new];
        cfg.snapshotWidth = @1100;
        [view takeSnapshotWithConfiguration:cfg completionHandler:^(NSImage *img,NSError *err){
            NSData *png = [[NSBitmapImageRep imageRepWithData:img.TIFFRepresentation]
                representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
            [png writeToFile:[self.output stringByAppendingPathComponent:[self.mode stringByAppendingString:@".png"]] atomically:YES];
            [self finish:result];
        }];
    }];
}
- (void)webView:(WKWebView *)view didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)err {
    [self finish:err.description];
}
@end
int main(void) {
    @autoreleasepool {
        NSApplication *app=NSApplication.sharedApplication;
        WindowTest *test=[WindowTest new];
        test.output=NSProcessInfo.processInfo.arguments[1];
        test.mode=NSProcessInfo.processInfo.arguments[2];
        app.delegate=test;
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 95*NSEC_PER_SEC),dispatch_get_main_queue(),^{
            [test finish:@"timeout"];
        });
        [app run];
    }
    return 0;
}
