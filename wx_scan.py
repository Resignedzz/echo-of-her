from pywxdump import get_wx_info
info = get_wx_info()
print(f"Found {len(info)} WeChat instances")
for i, wx in enumerate(info):
    print(f"[{i}] nickname={wx.get('nickname','?')}, wxid={wx.get('wxid','?')}, pid={wx.get('pid','?')}, version={wx.get('version','?')}")
