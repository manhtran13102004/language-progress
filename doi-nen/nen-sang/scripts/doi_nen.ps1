# Đổi nền Windows, VS Code và hình nền desktop: -Mode sang | toi. KHÔNG tắt máy.
# Hanzii tự theo Windows nhờ tiện ích ../hanzii-theo-windows. KHÔNG điều khiển cửa sổ Cốc Cốc (cướp focus).
# File phải lưu UTF-8 có BOM (Windows PowerShell 5.1).
param([Parameter(Mandatory)][ValidateSet('sang', 'toi')][string]$Mode)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
if ($Mode -eq 'sang') { $light = 1; $theme = 'Rosé Pine Dawn'; $wall = 'tiem-long-vat-dung-binh-minh.png' }
else { $light = 0; $theme = 'Everforest Dark'; $wall = 'tiem-long-vat-dung.png' }
$fail = 0

# 1. Windows
try {
    $k = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize'
    Set-ItemProperty $k AppsUseLightTheme $light -Type DWord
    Set-ItemProperty $k SystemUsesLightTheme $light -Type DWord
    Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern IntPtr SendMessageTimeout(IntPtr h,uint m,IntPtr w,string l,uint f,uint t,out IntPtr r);'
    $r = [IntPtr]::Zero
    [void][W.U]::SendMessageTimeout([IntPtr]0xffff, 0x1A, [IntPtr]::Zero, 'ImmersiveColorSet', 2, 2000, [ref]$r)
    $v = Get-ItemProperty $k
    if ($v.AppsUseLightTheme -ne $light -or $v.SystemUsesLightTheme -ne $light) { throw 'giá trị chưa đổi' }
    'Windows: OK'
} catch { $fail = 1; "Windows: LỖI - $_" }

# 2. VS Code (JSONC: chỉ thay đúng giá trị colorTheme)
try {
    $f = "$env:APPDATA\Code\User\settings.json"
    $enc = New-Object Text.UTF8Encoding($false)
    $rx = '("workbench\.colorTheme"\s*:\s*)"[^"]*"'
    $t = [IO.File]::ReadAllText($f, $enc)
    if ($t -notmatch $rx) { throw 'không thấy workbench.colorTheme' }
    $n = [regex]::Replace($t, $rx, ('$1"' + $theme + '"'))
    if ($n -ne $t) { [IO.File]::WriteAllText($f, $n, $enc) }
    'VS Code: OK'
} catch { $fail = 1; "VS Code: LỖI - $_" }

# 3. Hình nền desktop (ảnh trong thư mục Pictures; muốn dùng ảnh khác thì sửa $wall ở trên)
try {
    $img = Join-Path ([Environment]::GetFolderPath('MyPictures')) $wall
    if (-not (Test-Path -LiteralPath $img)) { throw "không thấy $img" }
    $d = 'HKCU:\Control Panel\Desktop'
    Set-ItemProperty $d WallpaperStyle '10'
    Set-ItemProperty $d TileWallpaper '0'
    Add-Type -Namespace W -Name P -MemberDefinition '[DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern bool SystemParametersInfo(uint a,uint b,string c,uint d);'
    if (-not [W.P]::SystemParametersInfo(20, 0, $img, 3)) { throw 'Windows từ chối đổi' }
    if ((Get-ItemProperty $d).WallPaper -ne $img) { throw 'giá trị chưa đổi' }
    'Hình nền: OK'
} catch { $fail = 1; "Hình nền: LỖI - $_" }

exit $fail
