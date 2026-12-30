#import <Foundation/Foundation.h>
#import <ImageIO/ImageIO.h>
#import <LocalAuthentication/LocalAuthentication.h>
#import <UserNotifications/UserNotifications.h>

// No shared cookies, disk cache or forwarding a request to a different host.
@interface LifeNetwork : NSObject <NSURLSessionTaskDelegate>
@end
@implementation LifeNetwork
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task
 willPerformHTTPRedirection:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request
 completionHandler:(void (^)(NSURLRequest *))completionHandler {
    completionHandler(nil);
}
@end

static char *reply(NSDictionary *data){
    NSData *encoded=[NSJSONSerialization dataWithJSONObject:data options:0 error:nil];
    return strdup([[[NSString alloc] initWithData:encoded encoding:NSUTF8StringEncoding] UTF8String]);
}
static char *fail(NSString *msg){return reply(@{@"error":msg});}

char *lifeos_services(const char *raw){
  @autoreleasepool {
    NSData *data=[NSData dataWithBytes:raw length:strlen(raw)];
    NSDictionary *args=[NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    NSString *op=args[@"action"];
    dispatch_semaphore_t sem=dispatch_semaphore_create(0);
    __block BOOL success=NO;
    if([op isEqual:@"thumbnail"]){
        NSData *src=[[NSData alloc] initWithBase64EncodedString:args[@"body"] options:0];
        CGImageSourceRef source=src ? CGImageSourceCreateWithData((__bridge CFDataRef)src,NULL) : NULL;
        if(!source)return fail(@"无法预览图片");
        NSDictionary *options=@{(__bridge NSString *)kCGImageSourceCreateThumbnailFromImageAlways:@YES,
        (__bridge NSString *)kCGImageSourceCreateThumbnailWithTransform:@YES,
        (__bridge NSString *)kCGImageSourceThumbnailMaxPixelSize:@384};
        CGImageRef image=CGImageSourceCreateThumbnailAtIndex(source,0,(__bridge CFDictionaryRef)options);
        CFRelease(source);
        if(!image)return fail(@"无法建立缩略图");
        NSMutableData *output=[NSMutableData data];
        CGImageDestinationRef destination=CGImageDestinationCreateWithData((__bridge CFMutableDataRef)output,CFSTR("public.png"),1,NULL);
        if(destination)CGImageDestinationAddImage(destination,image,NULL);
        BOOL ok=destination && CGImageDestinationFinalize(destination);
        if(destination)CFRelease(destination);
        CGImageRelease(image);
        return ok ? reply(@{@"data":[output base64EncodedStringWithOptions:0]}) : fail(@"无法生成封面预览");
    }
    if([op isEqual:@"widget"]){
        // A separate read-only preference domain for the extension. Never
        // expose a file location, identifier, title, or a full record.
        CFStringRef domain=CFSTR("app.lifeos.journal.widget-summary");
        NSDictionary *numbers=args[@"summary"];
        NSMutableDictionary *value=nil;
        if([numbers isKindOfClass:NSDictionary.class]){
            value=[numbers mutableCopy];
            value[@"at"]=@([NSDate date].timeIntervalSince1970);
        }
        CFPreferencesSetAppValue(CFSTR("today"),(__bridge CFPropertyListRef)value,domain);
        if(!CFPreferencesAppSynchronize(domain))return fail(@"系统卡片摘要保存失败，请重新设置");
        return reply(@{@"ok":@YES});
    }
    if([op isEqual:@"touch"]||[op isEqual:@"owner"]){
        LAContext *context=[LAContext new];
        LAPolicy rule=[op isEqual:@"touch"]?LAPolicyDeviceOwnerAuthenticationWithBiometrics:LAPolicyDeviceOwnerAuthentication;
        if(![context canEvaluatePolicy:rule error:nil]) return fail(@"此 Mac 无法使用该验证方式，请检查系统设置");
        [context evaluatePolicy:rule localizedReason:[op isEqual:@"touch"]?@"解锁 LifeOS":@"验证 Mac 用户后重设 LifeOS 应用密码" reply:^(BOOL ok,NSError *e){ (void)e;
            success=ok; dispatch_semaphore_signal(sem);
        }];
        if(dispatch_semaphore_wait(sem,dispatch_time(DISPATCH_TIME_NOW,90*NSEC_PER_SEC))!=0){[context invalidate];return fail(@"系统验证已超时");}
        return success?reply(@{@"ok":@YES}):fail(@"系统验证未通过");
    }
    if([op isEqual:@"remind"]){
        UNUserNotificationCenter *center=[UNUserNotificationCenter currentNotificationCenter];
        [center requestAuthorizationWithOptions:(UNAuthorizationOptionAlert|UNAuthorizationOptionSound) completionHandler:^(BOOL granted,NSError *err){ (void)err;
            if(!granted){dispatch_semaphore_signal(sem);return;}
            UNMutableNotificationContent *note=[UNMutableNotificationContent new];
            note.title=args[@"title"];note.body=args[@"body"];note.sound=[UNNotificationSound defaultSound];
            [center addNotificationRequest:[UNNotificationRequest requestWithIdentifier:[NSUUID UUID].UUIDString content:note trigger:nil] withCompletionHandler:^(NSError *e){ success=(e==nil); dispatch_semaphore_signal(sem); }];
        }];
        if(dispatch_semaphore_wait(sem,dispatch_time(DISPATCH_TIME_NOW,60*NSEC_PER_SEC))!=0||!success)return fail(@"系统通知未开启，请在系统设置中允许 LifeOS 通知");
        return reply(@{@"ok":@YES});
    }
    if(![op isEqual:@"ai"])return fail(@"服务不可用");
    NSURL *url=[NSURL URLWithString:args[@"endpoint"]];
    if(![url.scheme.lowercaseString isEqual:@"https"] || !url.host.length || url.user || url.password || url.fragment || url.query) return fail(@"请使用不带密码和查询参数的 HTTPS 接口");
    NSMutableURLRequest *request=[NSMutableURLRequest requestWithURL:url];
    [request setHTTPMethod:@"POST"];
    [request setTimeoutInterval:60];
    [request setValue:@"application/json" forHTTPHeaderField:@"Content-Type"];
    [request setValue:[@"Bearer " stringByAppendingString:args[@"token"]] forHTTPHeaderField:@"Authorization"];
    NSDictionary *body=@{@"model":args[@"model"],@"messages":@[@{@"role":@"user",@"content":args[@"prompt"]}],@"stream":@NO};
    request.HTTPBody=[NSJSONSerialization dataWithJSONObject:body options:0 error:nil];
    NSURLSessionConfiguration *config=[NSURLSessionConfiguration ephemeralSessionConfiguration];
    config.HTTPCookieStorage=nil; config.URLCredentialStorage=nil; config.URLCache=nil;
    NSURLSession *session=[NSURLSession sessionWithConfiguration:config delegate:[LifeNetwork new] delegateQueue:nil];
    __block NSData *result=nil;
    __block NSInteger status=0;
    NSURLSessionDataTask *task=[session dataTaskWithRequest:request completionHandler:^(NSData *bytes,NSURLResponse *response,NSError *error){
        if(!error && [response isKindOfClass:NSHTTPURLResponse.class]){status=((NSHTTPURLResponse *)response).statusCode;result=bytes;}
        dispatch_semaphore_signal(sem);
    }];
    [task resume];
    long wait=dispatch_semaphore_wait(sem,dispatch_time(DISPATCH_TIME_NOW,65*NSEC_PER_SEC));
    [session invalidateAndCancel];
    if(wait!=0||!status)return fail(@"连接超时或不可用，请核对网络及接口地址");
    if(status<200||status>=300)return fail([NSString stringWithFormat:@"AI 服务返回 %ld，请检查地址、模型与凭据",(long)status]);
    if(!result.length||result.length>4*1024*1024)return fail(@"返回内容为空或过长");
    id response=[NSJSONSerialization JSONObjectWithData:result options:0 error:nil];
    id choices=[response isKindOfClass:NSDictionary.class]?response[@"choices"]:nil;
    id first=[choices isKindOfClass:NSArray.class]?[choices firstObject]:nil;
    id msg=[first isKindOfClass:NSDictionary.class]?first[@"message"]:nil;
    id content=[msg isKindOfClass:NSDictionary.class]?msg[@"content"]:nil;
    if(![content isKindOfClass:NSString.class]||[content length]==0)return fail(@"请核对接口是否兼容 Chat Completions");
    return reply(@{@"text":content});
  }
}
void lifeos_services_free(char *value){free(value);}
