#import <Cocoa/Cocoa.h>
static NSString *const kApp = @"io.github.parzival-samanyolu.nino";
@interface NinoTile : NSObject <NSDockTilePlugIn>
@property(strong) id watch;
@end
@implementation NinoTile
- (void)setDockTile:(NSDockTile *)tile {
  if (self.watch) [[NSDistributedNotificationCenter defaultCenter] removeObserver:self.watch];
  self.watch = nil;
  NSLog(@"NinoTile: tile %@", tile);
  if (!tile) return;
  [self draw:tile];
  __weak NinoTile *me = self;
  self.watch = [[NSDistributedNotificationCenter defaultCenter] addObserverForName:[kApp stringByAppendingString:@".look"] object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *n) { [me draw:tile]; }];
}
- (void)draw:(NSDockTile *)tile {
  CFPreferencesAppSynchronize((__bridge CFStringRef)kApp);
  NSString *who = CFBridgingRelease(CFPreferencesCopyAppValue(CFSTR("Character"), (__bridge CFStringRef)kApp));
  NSLog(@"NinoTile: %@", who);
  NSString *file = [who isEqual:@"ali"] ? [[NSBundle bundleForClass:self.class] pathForResource:@"ali" ofType:@"png"] : nil;
  NSImage *image = file ? [[NSImage alloc] initWithContentsOfFile:file] : nil;
  tile.contentView = image ? [NSImageView imageViewWithImage:image] : nil;
  [tile display];
}
@end
