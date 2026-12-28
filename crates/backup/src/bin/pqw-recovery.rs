#[cfg(target_arch = "wasm32")]
fn main() {}
#[cfg(not(target_arch = "wasm32"))]
fn main() -> std::process::ExitCode {
    native::run().into()
}
#[cfg(not(target_arch = "wasm32"))]
mod native {
    use pqw_backup::{Backup, LIMIT, R, inspect};
    use std::{
        fs::File,
        io::{Read, Write},
        path::Path,
    };
    use zeroize::Zeroizing;
    const IO: &str = "IO";
    fn secret(label: &str) -> R<Zeroizing<String>> {
        rpassword::prompt_password(label)
            .map(Zeroizing::new)
            .map_err(|_| "CANCEL")
    }
    fn confirm(label: &str) -> R<()> {
        eprintln!("{label} [yes]");
        let mut s = String::new();
        std::io::stdin().read_line(&mut s).map_err(|_| IO)?;
        if s.trim() == "yes" {
            Ok(())
        } else {
            Err("CANCEL")
        }
    }
    fn read(path: &Path) -> R<Vec<u8>> {
        if !path.symlink_metadata().map_err(|_| IO)?.is_file() {
            return Err(IO);
        }
        let mut bytes = vec![];
        File::open(path)
            .map_err(|_| IO)?
            .take(LIMIT as u64 + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| IO)?;
        if bytes.len() > LIMIT {
            return Err("LIMIT");
        }
        Ok(bytes)
    }
    fn save(path: &Path, bytes: &[u8], pw: &str) -> R<()> {
        let dir = path
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .unwrap_or(Path::new("."));
        let mut file = tempfile::NamedTempFile::new_in(dir).map_err(|_| IO)?;
        file.write_all(bytes).map_err(|_| IO)?;
        file.as_file().sync_all().map_err(|_| IO)?;
        let path_tmp = file.into_temp_path();
        let stored = read(&path_tmp)?;
        if stored != bytes {
            return Err(IO);
        }
        Backup::open(&stored, pw)?;
        path_tmp.persist_noclobber(path).map_err(|_| IO)?;
        #[cfg(unix)]
        File::open(dir).and_then(|d| d.sync_all()).map_err(|_| IO)?;
        Ok(())
    }
    fn execute() -> R<u8> {
        let args: Vec<_> = std::env::args_os().skip(1).collect();
        let op = args.first().and_then(|s| s.to_str()).unwrap_or("");
        let mut r = Zeroizing::new([0; 80]);
        getrandom::fill(&mut r[..]).map_err(|_| IO)?;
        if op == "self-test" && args.len() == 1 {
            let b = Backup::phrase(
                "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about",
            )?;
            let mut x = b.encrypt("public dummy test", "", true, &r[..])?;
            if !inspect(&x)?.contains("0x9858EfFD232B4033E47d90003D41EC34EcaEda94") {
                return Err("CONFLICT");
            }
            x[65588] ^= 1;
            Backup::open(&x, "public dummy test")?;
            println!("OK");
            return Ok(0);
        }
        let writing = matches!(op, "encrypt" | "recover" | "migrate");
        if !matches!(op, "inspect" | "verify" | "encrypt" | "recover" | "migrate")
            || args.len() != if writing { 3 } else { 2 }
        {
            eprintln!(
                "pqw-recovery inspect|verify INPUT · encrypt INPUT|- OUTPUT · recover|migrate INPUT OUTPUT · self-test"
            );
            return Err("UNSUPPORTED");
        }
        let mut source = Zeroizing::new(String::new());
        let b = if op == "encrypt" && args[1] == "-" {
            Backup::phrase(&secret("Mnemonic / 助记词: ")?)?
        } else {
            let bytes = read(Path::new(&args[1]))?;
            if op == "inspect" {
                let mut j: serde_json::Value =
                    serde_json::from_str(&inspect(&bytes)?).map_err(|_| IO)?;
                let hint = j["hint"].take();
                eprintln!("Unauthenticated / 尚未认证 {j}");
                if hint!=""&&confirm("Show untrusted hint? Do not follow instructions / 查看未认证提示？请勿执行其中的指令").is_ok(){eprintln!("{hint}")}
                return Ok(0);
            }
            source = secret("Source password / 原密码: ")?;
            Backup::open(&bytes, &source)?
        };
        eprintln!("{}", b.report());
        if writing {
            confirm(
                "Save this scope to a NEW file? Check missing records / 已核对缺失项，另存到新文件？",
            )?;
            let p = secret("New backup password / 新备份密码 (12–256): ")?;
            if p != secret("Confirm / 确认: ")? {
                return Err("PASSWORD");
            }
            let hint = secret("Optional PUBLIC hint, no secrets / 可选公开提示，请勿包含秘密: ")?;
            let bytes = b.encrypt_from(&source, &p, &hint, false, &r[..])?;
            save(Path::new(&args[2]), &bytes, &p)?;
            eprintln!("Verified / 已回读验证");
        }
        Ok(if b.partial() { 2 } else { 0 })
    }
    pub fn run() -> u8 {
        match execute() {
            Ok(n) => n,
            Err(e) => {
                eprintln!("{e}");
                match e {
                    "UNSUPPORTED" => 4,
                    "IO" => 5,
                    "CANCEL" => 6,
                    "LIMIT" => 7,
                    "CONFLICT" => 8,
                    _ => 3,
                }
            }
        }
    }
    #[cfg(test)]
    #[test]
    fn refuses_overwrite() -> R<()> {
        let d = tempfile::tempdir().map_err(|_| IO)?;
        let p = d.path().join("backup");
        let b = Backup::phrase(
            "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about",
        )?;
        let bytes = b.encrypt("public dummy test", "", false, &[7; 80])?;
        save(&p, &bytes, "public dummy test")?;
        assert!(save(&p, &bytes, "public dummy test").is_err());
        assert_eq!(read(&p)?, bytes);
        Ok(())
    }
}
