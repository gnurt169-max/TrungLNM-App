//
//  MacDisplayServer-Bridging-Header.h
//  MacDisplayServer
//
//  Private CoreGraphics CGVirtualDisplay API declarations for macOS 15+ (Apple Silicon).
//

#ifndef MacDisplayServer_Bridging_Header_h
#define MacDisplayServer_Bridging_Header_h

#import <Foundation/Foundation.h>
#import <CoreGraphics/CoreGraphics.h>

NS_ASSUME_NONNULL_BEGIN

@class CGVirtualDisplay;
@class CGVirtualDisplayDescriptor;
@class CGVirtualDisplayMode;
@class CGVirtualDisplaySettings;

typedef void (^CGVirtualDisplayTerminationHandler)(CGVirtualDisplay *display, id _Nullable error);

@interface CGVirtualDisplayDescriptor : NSObject

@property (nonatomic, copy, nullable) NSString *name;
@property (nonatomic, assign) uint32_t maxPixelsWide;
@property (nonatomic, assign) uint32_t maxPixelsHigh;
@property (nonatomic, assign) CGSize sizeInMillimeters;
@property (nonatomic, assign) uint32_t productID;
@property (nonatomic, assign) uint32_t vendorID;
@property (nonatomic, assign) uint32_t serialNum;
@property (nonatomic, assign) CGPoint redPrimary;
@property (nonatomic, assign) CGPoint greenPrimary;
@property (nonatomic, assign) CGPoint bluePrimary;
@property (nonatomic, assign) CGPoint whitePoint;
@property (nonatomic, strong, nullable) dispatch_queue_t queue;
@property (nonatomic, copy, nullable) CGVirtualDisplayTerminationHandler terminationHandler;

@end

@interface CGVirtualDisplayMode : NSObject

@property (nonatomic, readonly) uint32_t width;
@property (nonatomic, readonly) uint32_t height;
@property (nonatomic, readonly) double refreshRate;

- (instancetype)initWithWidth:(uint32_t)width
                       height:(uint32_t)height
                  refreshRate:(double)refreshRate;

@end

@interface CGVirtualDisplaySettings : NSObject

@property (nonatomic, assign) uint32_t hiDPI;
@property (nonatomic, copy, nullable) NSArray<CGVirtualDisplayMode *> *modes;

@end

@interface CGVirtualDisplay : NSObject

@property (nonatomic, readonly) CGDirectDisplayID displayID;

- (nullable instancetype)initWithDescriptor:(CGVirtualDisplayDescriptor *)descriptor;
- (BOOL)applySettings:(CGVirtualDisplaySettings *)settings;

@end

NS_ASSUME_NONNULL_END

#endif /* MacDisplayServer_Bridging_Header_h */
