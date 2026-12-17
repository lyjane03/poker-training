// 独立的 Mac 窗口，只加载签入应用包的训练文件。终端和浏览器均不参与启动。
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

@interface Trainer : NSObject <NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply>
@property(strong) NSWindow *window;
@property(strong) WKWebView *page;
@property(strong) NSURL *entry;
@property(strong) NSTask *coach;
@end

@implementation Trainer
- (void)applicationDidFinishLaunching:(NSNotification *)note {
    NSMenu *bar = [NSMenu new];
    NSMenu *app = [NSMenu new];
    [bar addItemWithTitle:@"" action:nil keyEquivalent:@""].submenu = app;
    [app addItemWithTitle:@"关于德扑训练室" action:@selector(orderFrontStandardAboutPanel:) keyEquivalent:@""];
    [app addItem:NSMenuItem.separatorItem];
    [app addItemWithTitle:@"隐藏德扑训练室" action:@selector(hide:) keyEquivalent:@"h"];
    [app addItemWithTitle:@"退出德扑训练室" action:@selector(terminate:) keyEquivalent:@"q"];
    NSMenu *edit = [[NSMenu alloc] initWithTitle:@"编辑"];
    [bar addItemWithTitle:@"编辑" action:nil keyEquivalent:@""].submenu = edit;
    [edit addItemWithTitle:@"撤销" action:@selector(undo:) keyEquivalent:@"z"];
    [edit addItemWithTitle:@"剪切" action:@selector(cut:) keyEquivalent:@"x"];
    [edit addItemWithTitle:@"复制" action:@selector(copy:) keyEquivalent:@"c"];
    [edit addItemWithTitle:@"粘贴" action:@selector(paste:) keyEquivalent:@"v"];
    [edit addItemWithTitle:@"全选" action:@selector(selectAll:) keyEquivalent:@"a"];
    NSMenu *win = [[NSMenu alloc] initWithTitle:@"窗口"];
    [bar addItemWithTitle:@"窗口" action:nil keyEquivalent:@""].submenu = win;
    [win addItemWithTitle:@"最小化" action:@selector(performMiniaturize:) keyEquivalent:@"m"];
    [win addItemWithTitle:@"关闭窗口" action:@selector(performClose:) keyEquivalent:@"w"];
    NSApp.mainMenu = bar;

    WKWebViewConfiguration *cfg = [WKWebViewConfiguration new];
    [cfg.userContentController addScriptMessageHandlerWithReply:self contentWorld:WKContentWorld.pageWorld name:@"pokerCoach"];
    NSRect screen = NSScreen.mainScreen.visibleFrame;
    NSRect rect = NSMakeRect(0,0,MIN(1440,screen.size.width-36),MIN(900,screen.size.height-64));
    self.window = [[NSWindow alloc] initWithContentRect:rect
        styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskResizable | NSWindowStyleMaskMiniaturizable
        backing:NSBackingStoreBuffered defer:NO];
    self.window.title = @"德扑训练室";
    self.window.releasedWhenClosed = NO;
    self.window.contentMinSize = NSMakeSize(390,540);
    self.window.appearance = [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
    [self.window center];
    [self.window setFrameAutosaveName:@"TrainerMain"];
    self.page = [[WKWebView alloc] initWithFrame:rect configuration:cfg];
    self.page.navigationDelegate = self;
    self.page.UIDelegate = self;
    self.window.contentView = self.page;
    [self.window makeFirstResponder:self.page];
    [self.window makeKeyAndOrderFront:nil];
    [NSApp activateIgnoringOtherApps:YES];
    self.entry = [NSBundle.mainBundle URLForResource:@"index" withExtension:@"html" subdirectory:@"trainer"];
    [self.page loadFileURL:self.entry allowingReadAccessToURL:self.entry.URLByDeletingLastPathComponent];
}

- (void)webView:(WKWebView *)view decidePolicyForNavigationAction:(WKNavigationAction *)action
    decisionHandler:(void (^)(WKNavigationActionPolicy))decide {
    BOOL local = action.targetFrame.isMainFrame && [action.request.URL isEqual:self.entry];
    decide(local ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
}

- (void)webView:(WKWebView *)view runJavaScriptConfirmPanelWithMessage:(NSString *)text
    initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(BOOL))done {
    NSAlert *alert = [NSAlert new];
    alert.messageText = text;
    [alert addButtonWithTitle:@"取消"];
    [alert addButtonWithTitle:@"确认"];
    [alert beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse r) {
        done(r == NSAlertSecondButtonReturn);
    }];
}

- (void)webView:(WKWebView *)view runJavaScriptAlertPanelWithMessage:(NSString *)text
    initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(void))done {
    NSAlert *alert = [NSAlert new];
    alert.messageText = text;
    [alert addButtonWithTitle:@"知道了"];
    [alert beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse r) { done(); }];
}

- (NSString *)coachRuntime { return @"/Applications/ChatGPT.app/Contents/Resources/node"; }

- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)msg
    replyHandler:(void (^)(id, NSString *))reply {
    if (!msg.frameInfo.isMainFrame || msg.webView != self.page || ![self.page.URL isEqual:self.entry] ||
        ![msg.body isKindOfClass:NSDictionary.class] || ![NSJSONSerialization isValidJSONObject:msg.body]) {
        reply(nil,@"invalid"); return;
    }
    if (self.coach) { reply(@{@"error":@"busy"},nil); return; }
    NSData *body = [NSJSONSerialization dataWithJSONObject:msg.body options:NSJSONWritingSortedKeys error:nil];
    if (!body || body.length > 24576) { reply(nil,@"invalid"); return; }
    NSString *runtime = self.coachRuntime;
    if (![NSFileManager.defaultManager isExecutableFileAtPath:runtime]) {
        reply(@{@"error":@"missing"},nil); return;
    }

    NSTask *task = [NSTask new];
    task.executableURL = [NSURL fileURLWithPath:runtime];
    task.currentDirectoryURL = self.entry.URLByDeletingLastPathComponent;
    task.arguments = @[@"coach.cjs",@"--embedded"];
    NSMutableDictionary *env = [@{@"HOME":NSHomeDirectory(),@"TMPDIR":NSTemporaryDirectory(),
                                  @"PATH":@"/usr/bin:/bin:/usr/sbin:/sbin"} mutableCopy];
    for (NSString *key in @[@"HTTP_PROXY",@"HTTPS_PROXY",@"NO_PROXY",@"ALL_PROXY"]) {
        NSString *value = NSProcessInfo.processInfo.environment[key];
        if (value) env[key] = value;
    }
    task.environment = env;
    NSPipe *input = [NSPipe pipe], *output = [NSPipe pipe];
    task.standardInput = input;
    task.standardOutput = output;
    task.standardError = NSFileHandle.fileHandleWithNullDevice;
    if (![task launchAndReturnError:nil]) { reply(@{@"error":@"missing"},nil); return; }
    self.coach = task;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0), ^{
        NSFileHandle *writer = input.fileHandleForWriting;
        [writer writeData:body error:nil];
        [writer closeFile];
        NSData *data = [output.fileHandleForReading readDataToEndOfFile];
        [task waitUntilExit];
        id answer = data.length && !task.terminationStatus ? [NSJSONSerialization JSONObjectWithData:data options:0 error:nil] : nil;
        dispatch_async(dispatch_get_main_queue(), ^{
            self.coach = nil;
            reply([answer isKindOfClass:NSDictionary.class] ? answer : @{@"error":@"unavailable"}, nil);
        });
    });
}

- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)app { return YES; }
// WebKit 在单独进程中异步合并存储写入。关窗后保留进程完成本次提交。
- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)app {
    if (!self.page) return NSTerminateNow;
    [self.window orderOut:nil];
    __block BOOL waiting = YES;
    void (^finish)(void) = ^{
        if (!waiting) return;
        waiting = NO;
        [app replyToApplicationShouldTerminate:YES];
    };
    [self.page evaluateJavaScript:@"window.dispatchEvent(new Event('pagehide'))" completionHandler:^(id value, NSError *error) {
        WKWebsiteDataStore *store = self.page.configuration.websiteDataStore;
        [store fetchDataRecordsOfTypes:[NSSet setWithObject:WKWebsiteDataTypeLocalStorage]
            completionHandler:^(NSArray *records) {
                dispatch_after(dispatch_time(DISPATCH_TIME_NOW,NSEC_PER_SEC),dispatch_get_main_queue(),finish);
            }];
    }];
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,3*NSEC_PER_SEC),dispatch_get_main_queue(),finish);
    return NSTerminateLater;
}
- (void)applicationWillTerminate:(NSNotification *)note {
    if (self.coach.running) [self.coach terminate];
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)view { [view reload]; }
@end

#ifndef TRAINER_TEST
int main(void) {
    @autoreleasepool {
        NSApplication *app = NSApplication.sharedApplication;
        __attribute__((objc_precise_lifetime)) Trainer *trainer = [Trainer new];
        app.delegate = trainer;
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        [app run];
    }
    return 0;
}
#endif
