// Draws the app's icon in the Mac's Dock while the app is closed, so it shows the character you
// chose there too. This is Apple's way for an app to do that (NSDockTilePlugIn): the Dock keeps the
// icon it first saw, whatever happens to the app's file. The app leaves the choice in its own
// preferences and says so with a notification (src/main/installed-look.ts).
#import <Cocoa/Cocoa.h>

static NSString *const kApp = @"io.github.parzival-samanyolu.nino";

@interface NinoTile : NSObject <NSDockTilePlugIn>
@property(strong) id chosen;
@end

@implementation NinoTile

- (void)setDockTile:(NSDockTile *)tile {
  NSDistributedNotificationCenter *center = NSDistributedNotificationCenter.defaultCenter;
  if (self.chosen) [center removeObserver:self.chosen];
  self.chosen = nil;
  // No tile: the icon left the Dock.
  if (!tile) return;
  __weak NinoTile *me = self;
  self.chosen = [center addObserverForName:[kApp stringByAppendingString:@".look"]
                                    object:nil
                                     queue:NSOperationQueue.mainQueue
                                usingBlock:^(NSNotification *note) {
                                  [me draw:tile];
                                }];
  [self draw:tile];
}

- (void)draw:(NSDockTile *)tile {
  CFStringRef app = (__bridge CFStringRef)kApp;
  CFPreferencesAppSynchronize(app);
  id who = CFBridgingRelease(CFPreferencesCopyAppValue(CFSTR("Character"), app));
  NSImage *image = nil;
  // Nino too, once you came back to her: the Dock may have kept Ali as the app's own icon.
  if ([who isEqual:@"ali"] || [who isEqual:@"nino"]) image = [[NSBundle bundleForClass:self.class] imageForResource:who];
  // Never chosen: the tile shows the app's icon.
  tile.contentView = image ? [NSImageView imageViewWithImage:image] : nil;
  [tile display];
}

@end
