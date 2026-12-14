(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const config = window.HOLLOW_SUPABASE_CONFIG || {};
  const configured = Boolean(
    window.supabase &&
    config.url && config.publishableKey &&
    !config.url.includes("TU-PROYECTO") &&
    !config.publishableKey.includes("TU_CLAVE")
  );

  const client = configured
    ? window.supabase.createClient(config.url, config.publishableKey, {
        auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true }
      })
    : null;

  const NEWS_BUCKET = "news-images";
  const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
  const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

  let currentUser = null;
  let currentProfile = null;
  let previewObjectUrl = null;

  const dialog = $("accountDialog");
  const authView = $("authView");
  const profileView = $("profileView");
  const authStatus = $("authStatus");
  const newsStatus = $("newsStatus");
  const adminStatus = $("adminStatus");
  const accountOpen = $("accountOpen");

  function setStatus(node, message, type = "") {
    if (!node) return;
    node.textContent = message || "";
    node.className = "hr-status" + (type ? " " + type : "");
  }

  function localDateTimeValue(date = new Date()) {
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
  }

  function initializePublicationDate() {
    const input = $("newsPublishedAt");
    if (input && !input.value) input.value = localDateTimeValue();
  }

  function setAuthMode(mode) {
    const login = mode === "login";
    $("loginForm").hidden = !login;
    $("registerForm").hidden = login;
    $("showLogin").classList.toggle("active", login);
    $("showRegister").classList.toggle("active", !login);
    setStatus(authStatus, configured ? "" : "Para activar las cuentas, primero configura Supabase siguiendo LEEME.txt.");
  }

  function updateAccountUI() {
    const signedIn = Boolean(currentUser);
    authView.hidden = signedIn;
    profileView.hidden = !signedIn;

    if (!signedIn) {
      accountOpen.textContent = "Mi cuenta";
      $("adminPanel").hidden = true;
      return;
    }

    const displayName = currentProfile?.display_name || currentUser.user_metadata?.display_name || "Miembro Hollow Racing";
    const isAdmin = currentProfile?.role === "admin";
    $("profileName").textContent = displayName;
    $("profileEmail").textContent = currentUser.email || "";
    $("profileRole").textContent = isAdmin ? "Administrador" : "Miembro";
    $("profileAdminLink").hidden = !isAdmin;
    $("adminPanel").hidden = !isAdmin;
    accountOpen.textContent = isAdmin ? "Panel admin" : "Mi cuenta";
  }

  async function loadProfile(user) {
    currentUser = user || null;
    currentProfile = null;

    if (user && client) {
      const { data, error } = await client
        .from("profiles")
        .select("display_name, role")
        .eq("id", user.id)
        .maybeSingle();

      if (!error && data) currentProfile = data;
      if (error) console.warn("No se pudo cargar el perfil:", error.message);
    }

    updateAccountUI();
    if (currentProfile?.role === "admin") loadNews();
  }

  function formatNewsDate(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("es-ES", {
      day: "2-digit", month: "long", year: "numeric",
      hour: "2-digit", minute: "2-digit"
    }).format(date);
  }

  function makeNewsCard(item) {
    const article = document.createElement("article");
    article.className = "hr-news-card";

    const imageWrap = document.createElement("div");
    imageWrap.className = "hr-news-image-wrap";
    if (item.image_path && client) {
      const { data } = client.storage.from(NEWS_BUCKET).getPublicUrl(item.image_path);
      if (data?.publicUrl) {
        const image = document.createElement("img");
        image.className = "hr-news-image";
        image.src = data.publicUrl;
        image.alt = item.title ? `Fotografía: ${item.title}` : "Imagen de la noticia";
        image.loading = "lazy";
        image.onerror = () => {
          image.remove();
          const fallback = document.createElement("div");
          fallback.className = "hr-news-placeholder";
          fallback.textContent = "HR";
          imageWrap.appendChild(fallback);
        };
        imageWrap.appendChild(image);
      } else {
        const fallback = document.createElement("div");
        fallback.className = "hr-news-placeholder";
        fallback.textContent = "HR";
        imageWrap.appendChild(fallback);
      }
    } else {
      const fallback = document.createElement("div");
      fallback.className = "hr-news-placeholder";
      fallback.textContent = "HR";
      imageWrap.appendChild(fallback);
    }

    const body = document.createElement("div");
    body.className = "hr-news-body";

    const meta = document.createElement("div");
    meta.className = "hr-news-meta";

    const category = document.createElement("span");
    category.className = "hr-news-category";
    category.textContent = item.category || "Noticias";

    const date = document.createElement("span");
    date.className = "hr-news-date";
    date.textContent = formatNewsDate(item.published_at);

    meta.append(category, date);

    const title = document.createElement("h3");
    title.textContent = item.title;

    const excerpt = document.createElement("p");
    excerpt.textContent = item.excerpt;

    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "Leer noticia";
    const content = document.createElement("p");
    content.textContent = item.content;
    details.append(summary, content);

    body.append(meta, title, excerpt, details);

    const publicationTime = item.published_at ? new Date(item.published_at).getTime() : 0;
    if (currentProfile?.role === "admin" && publicationTime > Date.now()) {
      const scheduled = document.createElement("div");
      scheduled.className = "hr-news-scheduled";
      scheduled.textContent = "Publicación programada";
      body.appendChild(scheduled);
    }

    article.append(imageWrap, body);
    return article;
  }

  async function loadNews() {
    const grid = $("newsGrid");
    grid.replaceChildren();

    if (!client) {
      setStatus(newsStatus, "Las noticias aparecerán aquí cuando se conecte la base de datos de Hollow Racing.");
      return;
    }

    setStatus(newsStatus, "Cargando publicaciones…");
    const { data, error } = await client
      .from("news")
      .select("id, title, excerpt, content, category, published_at, image_path")
      .order("published_at", { ascending: false })
      .limit(30);

    if (error) {
      setStatus(newsStatus, "No se pudieron cargar las noticias. Comprueba que has ejecutado el schema.sql actualizado.", "error");
      console.error(error);
      return;
    }

    if (!data || data.length === 0) {
      setStatus(newsStatus, "Todavía no hay noticias publicadas. ¡Pronto tendremos novedades!");
      return;
    }

    const visibleNews = data.filter(item =>
      currentProfile?.role === "admin" || new Date(item.published_at).getTime() <= Date.now()
    );
    const scheduledCount = data.length - visibleNews.length;
    setStatus(
      newsStatus,
      visibleNews.length
        ? `${visibleNews.length} noticia${visibleNews.length === 1 ? "" : "s"} publicada${visibleNews.length === 1 ? "" : "s"}.${currentProfile?.role === "admin" && scheduledCount ? ` ${scheduledCount} programada${scheduledCount === 1 ? "" : "s"}.` : ""}`
        : "Todavía no hay noticias publicadas. ¡Pronto tendremos novedades!"
    );
    visibleNews.forEach(item => grid.appendChild(makeNewsCard(item)));
  }

  async function uploadNewsImage(file) {
    if (!file || file.size === 0) return null;
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      throw new Error("Formato no válido. Utiliza JPG, PNG o WebP.");
    }
    if (file.size > MAX_IMAGE_BYTES) {
      throw new Error("La imagen supera el límite de 5 MB.");
    }

    const extensionByType = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp"
    };
    const extension = extensionByType[file.type];
    const uniqueName = `${crypto.randomUUID()}.${extension}`;
    const path = `${currentUser.id}/${uniqueName}`;

    const { error } = await client.storage
      .from(NEWS_BUCKET)
      .upload(path, file, {
        cacheControl: "3600",
        contentType: file.type,
        upsert: false
      });

    if (error) throw error;
    return path;
  }

  $("accountOpen").addEventListener("click", (event) => {
    event.preventDefault();
    if (!dialog.open) dialog.showModal();
    if (!currentUser) setAuthMode("login");
  });

  $("accountClose").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });

  $("showLogin").addEventListener("click", () => setAuthMode("login"));
  $("showRegister").addEventListener("click", () => setAuthMode("register"));

  $("loginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!client) return setStatus(authStatus, "Configura Supabase antes de iniciar sesión.", "error");

    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") || "").trim();
    const password = String(form.get("password") || "");
    const submit = event.currentTarget.querySelector('button[type="submit"]');
    submit.disabled = true;
    setStatus(authStatus, "Iniciando sesión…");

    const { data, error } = await client.auth.signInWithPassword({ email, password });
    submit.disabled = false;

    if (error) return setStatus(authStatus, error.message, "error");
    await loadProfile(data.user);
    setStatus(authStatus, "Sesión iniciada.", "success");
    event.currentTarget.reset();
  });

  $("registerForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!client) return setStatus(authStatus, "Configura Supabase antes de crear cuentas.", "error");

    const form = new FormData(event.currentTarget);
    const displayName = String(form.get("displayName") || "").trim();
    const email = String(form.get("email") || "").trim();
    const password = String(form.get("password") || "");
    const submit = event.currentTarget.querySelector('button[type="submit"]');
    submit.disabled = true;
    setStatus(authStatus, "Creando cuenta…");

    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: {
        data: { display_name: displayName },
        emailRedirectTo: window.location.origin
      }
    });
    submit.disabled = false;

    if (error) return setStatus(authStatus, error.message, "error");

    event.currentTarget.reset();
    if (data.session && data.user) {
      await loadProfile(data.user);
      setStatus(authStatus, "Cuenta creada correctamente.", "success");
    } else {
      setStatus(authStatus, "Cuenta creada. Revisa tu correo para confirmar la dirección antes de iniciar sesión.", "success");
      setAuthMode("login");
    }
  });

  $("signOut").addEventListener("click", async () => {
    if (!client) return;
    const { error } = await client.auth.signOut();
    if (error) return setStatus(authStatus, error.message, "error");
    currentUser = null;
    currentProfile = null;
    updateAccountUI();
    setAuthMode("login");
    setStatus(authStatus, "Has cerrado sesión.", "success");
    await loadNews();
  });

  $("goAdmin").addEventListener("click", () => dialog.close());

  $("newsImage").addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    const preview = $("newsImagePreview");
    const image = $("newsImagePreviewImg");

    if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = null;

    if (!file) {
      preview.hidden = true;
      image.removeAttribute("src");
      return;
    }

    if (!ALLOWED_IMAGE_TYPES.includes(file.type) || file.size > MAX_IMAGE_BYTES) {
      preview.hidden = true;
      event.target.value = "";
      setStatus(adminStatus, "La imagen debe ser JPG, PNG o WebP y pesar como máximo 5 MB.", "error");
      return;
    }

    previewObjectUrl = URL.createObjectURL(file);
    image.src = previewObjectUrl;
    preview.hidden = false;
    setStatus(adminStatus, "");
  });

  $("newsForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!client || !currentUser || currentProfile?.role !== "admin") {
      return setStatus(adminStatus, "No tienes permisos para publicar noticias.", "error");
    }

    const form = new FormData(event.currentTarget);
    const title = String(form.get("title") || "").trim();
    const category = String(form.get("category") || "Novedades del equipo");
    const excerpt = String(form.get("excerpt") || "").trim();
    const content = String(form.get("content") || "").trim();
    const publishedAtValue = String(form.get("publishedAt") || "");
    const chosenDate = new Date(publishedAtValue);

    if (!publishedAtValue || Number.isNaN(chosenDate.getTime())) {
      return setStatus(adminStatus, "Selecciona una fecha y hora de publicación válidas.", "error");
    }

    const imageFile = form.get("image");
    const submit = event.currentTarget.querySelector('button[type="submit"]');
    submit.disabled = true;
    setStatus(adminStatus, "Preparando la noticia…");

    let imagePath = null;
    try {
      if (imageFile instanceof File && imageFile.size > 0) {
        setStatus(adminStatus, "Subiendo fotografía…");
        imagePath = await uploadNewsImage(imageFile);
      }

      const payload = {
        title,
        category,
        excerpt,
        content,
        published_at: chosenDate.toISOString(),
        image_path: imagePath,
        author_id: currentUser.id
      };

      setStatus(adminStatus, "Guardando noticia…");
      const { error } = await client.from("news").insert(payload);

      if (error) {
        if (imagePath) {
          await client.storage.from(NEWS_BUCKET).remove([imagePath]);
        }
        throw error;
      }

      event.currentTarget.reset();
      if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
      previewObjectUrl = null;
      $("newsImagePreview").hidden = true;
      $("newsImagePreviewImg").removeAttribute("src");
      initializePublicationDate();

      const scheduled = chosenDate.getTime() > Date.now();
      setStatus(
        adminStatus,
        scheduled
          ? "Noticia programada. Se publicará automáticamente en la fecha elegida."
          : "Noticia publicada correctamente.",
        "success"
      );
      await loadNews();
      $("noticias").scrollIntoView({ behavior: "smooth" });
    } catch (error) {
      console.error("Error al crear la noticia:", error);
      setStatus(adminStatus, "No se pudo guardar la noticia: " + (error.message || "Error desconocido."), "error");
    } finally {
      submit.disabled = false;
    }
  });

  if (!configured) {
    setStatus(newsStatus, "Configura Supabase para activar el registro, el inicio de sesión y las noticias.");
    setStatus(authStatus, "La web está preparada, pero falta conectar un proyecto Supabase. Consulta LEEME.txt.");
  } else {
    client.auth.getSession().then(({ data, error }) => {
      if (error) console.warn(error.message);
      loadProfile(data?.session?.user || null);
      loadNews();
    });
    client.auth.onAuthStateChange((_event, session) => {
      Promise.resolve().then(() => loadProfile(session?.user || null));
    });
    loadNews();
  }

  initializePublicationDate();
  setAuthMode("login");
})();
